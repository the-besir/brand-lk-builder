import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Access, ChatMember, ChatRoom } from '@prisma/client';
import { AuditService } from '../../audit/audit.service';
import type { AuthUser } from '../../auth/auth.types';
import { FilesService } from '../../files/files.service';
import { PrismaService } from '../../prisma/prisma.service';
import { CHAT_DRIVE_FOLDER } from '../drive.service';
import { isBoss, WorkLib } from '../work-lib';
import type {
  ChatScope,
  ChatUploadDto,
  FeedQueryDto,
  ParticipantsDto,
  PrefsDto,
  RoomCreateDto,
  RoomSearchDto,
  RoomsQueryDto,
  SendDto,
} from './chat.dto';
import {
  exportName,
  exportText,
  parseMentions,
  previewText,
} from './chat.util';

const PAGE = 100;
const AFTER_PAGE = 200;
const AROUND = 40;
const PHOTO_PAGE = 60;
const FIND_PAGE = 30;
const EXPORT_MAX = 20_000;
const READ_ONLY = {
  archived: '보관된 채팅방이에요. 읽기만 돼요.',
  trashed: '휴지통에 있는 현장이에요. 현장을 되살리면 다시 대화할 수 있어요.',
  gone: '지워진 현장의 대화예요. 읽기만 돼요.',
};

type ProjectBit = {
  id: string;
  name: string;
  status: string;
  colorKey: string | null;
  deletedAt: Date | null;
};

/** 방 하나를 볼 때 늘 같이 필요한 것 */
interface Ctx {
  room: ChatRoom;
  me: ChatMember | null;
  project: ProjectBit | null;
  name: string;
  trashed: boolean;
  gone: boolean;
  readOnly: string | null;
  joined: boolean;
  canWrite: boolean;
  canSend: boolean;
}

const msgInclude = {
  files: { orderBy: { sort: 'asc' } },
} satisfies Prisma.ChatMessageInclude;
type MsgRow = Prisma.ChatMessageGetPayload<{ include: typeof msgInclude }>;

const RANK: Record<Access, number> = { NONE: 0, READ: 1, WRITE: 2 };

/**
 * 채팅방 (메뉴 chat). 화면이 몇 초마다 새 말을 받아 간다(웹소켓 없음).
 * - 일반 대화방은 채팅 권한이 있는 회사 사람 누구나 읽을 수 있다(비공개 방 없음). 참여한 사람만 말을 보내고 알림을 받는다
 * - 현장 채팅방은 현장을 볼 수 있는 사람(대표 · 운영자 · 프로젝트 권한)만 읽는다. 현장마다 하나
 * - 안 읽은 수는 방마다 사람마다 남긴 읽은 때(ChatMember.readAt) 뒤의 남의 말
 * - 지우기는 쓴 사람이(내용 숨김), 파기는 대표가(내용 · 이름 · 첨부를 지움) 한다
 */
@Injectable()
export class ChatService {
  private readonly logger = new Logger(ChatService.name);
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly files: FilesService,
    private readonly lib: WorkLib,
  ) {}

  /* ───────── 권한 ───────── */

  private level(u: AuthUser): Access {
    if (isBoss(u)) return 'WRITE';
    if (u.kind !== 'STAFF') return 'NONE';
    return u.access.chat ?? 'NONE';
  }

  private canViewProjects(u: AuthUser) {
    return (
      isBoss(u) || (u.kind === 'STAFF' && (u.access.proj ?? 'NONE') !== 'NONE')
    );
  }

  /** 파기는 대표 · 운영자와 직원 정보의 직급이 대표(OWNER)인 사람 */
  private async canRedact(u: AuthUser) {
    if (isBoss(u)) return true;
    const p = await this.prisma.staffProfile.findUnique({
      where: { userId: u.id },
      select: { orgRole: true },
    });
    return p?.orgRole === 'OWNER';
  }

  private mustWrite(u: AuthUser) {
    if (RANK[this.level(u)] < RANK.WRITE)
      throw new ForbiddenException('채팅방 쓰기 권한이 없어요.');
  }

  /* ───────── 방 읽기 ───────── */

  private projectName(p: ProjectBit | null) {
    return p ? p.name : '지워진 현장';
  }

  private build(
    u: AuthUser,
    room: ChatRoom,
    me: ChatMember | null,
    project: ProjectBit | null,
  ): Ctx {
    const isProject = room.kind === 'PROJECT';
    const gone = isProject && !project;
    const trashed = isProject && !!project?.deletedAt;
    const readOnly = gone
      ? READ_ONLY.gone
      : trashed
        ? READ_ONLY.trashed
        : room.archived
          ? READ_ONLY.archived
          : null;
    const joined = !!me?.joined;
    const write = this.level(u) === 'WRITE';
    return {
      room,
      me,
      project,
      name: isProject ? this.projectName(project) : room.name,
      trashed,
      gone,
      readOnly,
      joined,
      canWrite: write && joined && !readOnly,
      canSend: write,
    };
  }

  /** 볼 수 있는 방인지 확인하고 방 · 내 자리 · 현장을 가져온다 */
  private async ctx(u: AuthUser, roomId: string): Promise<Ctx> {
    const room = await this.prisma.chatRoom.findUnique({
      where: { id: roomId },
      include: { members: { where: { userId: u.id } } },
    });
    if (!room) throw new NotFoundException('채팅방을 찾지 못했어요.');
    if (room.kind === 'PROJECT' && !this.canViewProjects(u))
      throw new ForbiddenException('이 현장을 볼 수 없어 대화도 볼 수 없어요.');
    const project = room.projectId
      ? await this.prisma.project.findUnique({
          where: { id: room.projectId },
          select: {
            id: true,
            name: true,
            status: true,
            colorKey: true,
            deletedAt: true,
          },
        })
      : null;
    const { members, ...bare } = room;
    return this.build(u, bare, members[0] ?? null, project);
  }

  private async info(u: AuthUser, c: Ctx) {
    const [count, memberCount, redact] = await Promise.all([
      this.prisma.chatMessage.count({
        where: { roomId: c.room.id, deletedAt: null, redactedAt: null },
      }),
      this.prisma.chatMember.count({
        where: { roomId: c.room.id, joined: true },
      }),
      this.canRedact(u),
    ]);
    return {
      id: c.room.id,
      kind: c.room.kind as 'PROJECT' | 'GENERAL',
      projectId: c.room.projectId,
      name: c.name,
      colorKey: c.project?.colorKey ?? null,
      projectStatus: c.project?.status ?? null,
      count,
      memberCount,
      joined: c.joined,
      pinned: !!c.me?.pinned,
      muted: !!c.me?.muted,
      archived: c.room.archived,
      trashed: c.trashed,
      gone: c.gone,
      readOnly: c.readOnly,
      canWrite: c.canWrite,
      canSend: c.canSend,
      canRedact: redact,
    };
  }

  async room(u: AuthUser, roomId: string) {
    const c = await this.ctx(u, roomId);
    return { room: await this.info(u, c) };
  }

  /** 이 사람이 볼 수 있는 모든 방 (내 자리 · 현장 포함) */
  private async visibleRooms(u: AuthUser) {
    const rooms = await this.prisma.chatRoom.findMany({
      where: this.canViewProjects(u) ? {} : { kind: 'GENERAL' },
      include: { members: { where: { userId: u.id } } },
      orderBy: [{ lastMessageAt: 'desc' }, { id: 'desc' }],
    });
    const pids = rooms.map((r) => r.projectId).filter((x): x is string => !!x);
    const projects = pids.length
      ? await this.prisma.project.findMany({
          where: { id: { in: pids } },
          select: {
            id: true,
            name: true,
            status: true,
            colorKey: true,
            deletedAt: true,
          },
        })
      : [];
    const pmap = new Map(projects.map((p) => [p.id, p]));
    return rooms.map(({ members, ...room }) =>
      this.build(
        u,
        room,
        members[0] ?? null,
        room.projectId ? (pmap.get(room.projectId) ?? null) : null,
      ),
    );
  }

  private scopeOf(c: Ctx): ChatScope {
    if (c.readOnly) return 'archived';
    return c.joined ? 'mine' : 'available';
  }

  /** 방마다 안 읽은 말 · 나를 부른 말 (참여한 방만) */
  private async unreadMap(userId: string) {
    const rows = await this.prisma.$queryRaw<
      { roomId: string; unread: number; mentions: number }[]
    >`
      SELECT m."roomId" AS "roomId",
             COUNT(*)::int AS "unread",
             COUNT(*) FILTER (WHERE ${userId} = ANY(m."mentions"))::int AS "mentions"
      FROM "ChatMessage" m
      JOIN "ChatMember" b ON b."roomId" = m."roomId" AND b."userId" = ${userId}
      WHERE b."joined" = true
        AND m."deletedAt" IS NULL
        AND m."redactedAt" IS NULL
        AND (m."userId" IS NULL OR m."userId" <> ${userId})
        AND m."createdAt" > COALESCE(b."readAt", b."joinedAt")
      GROUP BY m."roomId"`;
    return new Map(rows.map((r) => [r.roomId, r]));
  }

  /** 방마다 마지막 말 (지운 말 · 파기한 말은 건너뛴다) */
  private async lastMap(roomIds: string[]) {
    if (!roomIds.length)
      return new Map<
        string,
        { userId: string | null; text: string; files: number; images: number }
      >();
    const rows = await this.prisma.$queryRaw<
      {
        roomId: string;
        userId: string | null;
        text: string;
        files: number;
        images: number;
      }[]
    >`
      SELECT DISTINCT ON (m."roomId")
             m."roomId" AS "roomId", m."userId" AS "userId", m."text" AS "text",
             (SELECT COUNT(*)::int FROM "ChatAttachment" a WHERE a."messageId" = m."id") AS "files",
             (SELECT COUNT(*)::int FROM "ChatAttachment" a WHERE a."messageId" = m."id" AND a."image") AS "images"
      FROM "ChatMessage" m
      WHERE m."roomId" IN (${Prisma.join(roomIds)})
        AND m."deletedAt" IS NULL
        AND m."redactedAt" IS NULL
      ORDER BY m."roomId", m."seq" DESC`;
    return new Map(rows.map((r) => [r.roomId, r]));
  }

  private async countMap(roomIds: string[]) {
    if (!roomIds.length) return new Map<string, number>();
    const rows = await this.prisma.chatMessage.groupBy({
      by: ['roomId'],
      where: { roomId: { in: roomIds }, deletedAt: null, redactedAt: null },
      _count: { _all: true },
    });
    return new Map(rows.map((r) => [r.roomId, r._count._all]));
  }

  async rooms(u: AuthUser, q: RoomsQueryDto) {
    const scope = q.scope ?? 'mine';
    const limit = q.limit ?? 100;
    const offset = q.offset ?? 0;
    const all = await this.visibleRooms(u);
    const counts: Record<ChatScope, number> = {
      mine: 0,
      available: 0,
      archived: 0,
    };
    for (const c of all) counts[this.scopeOf(c)]++;
    const list = all.filter((c) => this.scopeOf(c) === scope);
    const page = list.slice(offset, offset + limit);
    const ids = page.map((c) => c.room.id);
    const [unread, last, cnt] = await Promise.all([
      this.unreadMap(u.id),
      this.lastMap(ids),
      this.countMap(ids),
    ]);
    const names = await this.lib.names([...last.values()].map((l) => l.userId));
    let unreadAll = 0;
    let mentionsAll = 0;
    for (const c of all) {
      if (this.scopeOf(c) !== 'mine') continue;
      const x = unread.get(c.room.id);
      if (!x) continue;
      if (!c.me?.muted) unreadAll += x.unread;
      mentionsAll += x.mentions;
    }
    return {
      rooms: page.map((c) => {
        const l = last.get(c.room.id);
        const x = c.joined && !c.readOnly ? unread.get(c.room.id) : undefined;
        return {
          id: c.room.id,
          kind: c.room.kind as 'PROJECT' | 'GENERAL',
          projectId: c.room.projectId,
          name: c.name,
          colorKey: c.project?.colorKey ?? null,
          projectStatus: c.project?.status ?? null,
          archived: c.room.archived,
          trashed: c.trashed,
          gone: c.gone,
          count: cnt.get(c.room.id) ?? 0,
          lastMessageAt: c.room.lastMessageAt.toISOString(),
          last: l
            ? {
                by: l.userId ? (names[l.userId] ?? null) : null,
                text: previewText(l.text, { count: l.files, images: l.images }),
              }
            : null,
          joined: c.joined,
          pinned: c.joined && !!c.me?.pinned,
          muted: !!c.me?.muted,
          unread: x?.unread ?? 0,
          mentionCount: x?.mentions ?? 0,
        };
      }),
      hasMore: offset + limit < list.length,
      offset,
      limit,
      counts,
      unread: unreadAll,
      mentions: mentionsAll,
    };
  }

  /** 알림 종 · 홈 카드: 안 읽은 대화가 있는 방 */
  async summary(u: AuthUser) {
    if (this.level(u) === 'NONE')
      return { unread: 0, mentions: 0, roomCount: 0, rooms: [] };
    const all = (await this.visibleRooms(u)).filter(
      (c) => this.scopeOf(c) === 'mine',
    );
    const unread = await this.unreadMap(u.id);
    let total = 0;
    let mentions = 0;
    const rooms: { id: string; name: string; link: string; unread: number }[] =
      [];
    for (const c of all) {
      const x = unread.get(c.room.id);
      if (!x) continue;
      mentions += x.mentions;
      if (c.me?.muted && !x.mentions) continue;
      total += x.unread;
      rooms.push({
        id: c.room.id,
        name: c.name,
        link: `/chat?room=${c.room.id}`,
        unread: x.unread,
      });
    }
    return {
      unread: total,
      mentions,
      roomCount: all.length,
      rooms: rooms.slice(0, 10),
    };
  }

  /* ───────── 사람 ───────── */

  /** 채팅을 쓸 수 있는 회사 사람 (대표 · 직원, 운영자 제외) */
  private async staff() {
    const users = await this.prisma.user.findMany({
      where: {
        active: true,
        OR: [
          { kind: 'ADMIN' },
          {
            kind: 'STAFF',
            permissions: {
              some: { menu: 'chat', access: { in: ['READ', 'WRITE'] } },
            },
          },
        ],
      },
      select: {
        id: true,
        name: true,
        kind: true,
        permissions: { where: { menu: 'proj' }, select: { access: true } },
      },
    });
    const profiles = users.length
      ? await this.prisma.staffProfile.findMany({
          where: { userId: { in: users.map((x) => x.id) } },
          select: { userId: true, jobRole: true, sort: true },
        })
      : [];
    const pmap = new Map(profiles.map((p) => [p.userId, p]));
    return users
      .map((x) => ({
        id: x.id,
        name: x.name,
        // 대표 계정은 직무를 따로 안 정했으면(기본값 '직원') '대표'로 보인다
        tag:
          x.kind === 'ADMIN' &&
          (!pmap.get(x.id)?.jobRole || pmap.get(x.id)?.jobRole === '직원')
            ? '대표'
            : (pmap.get(x.id)?.jobRole ?? null),
        sort: pmap.get(x.id)?.sort ?? 0,
        canViewProject:
          x.kind === 'ADMIN' || (x.permissions[0]?.access ?? 'NONE') !== 'NONE',
      }))
      .sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name, 'ko'));
  }

  async members() {
    const s = await this.staff();
    return { members: s.map(({ id, name, tag }) => ({ id, name, tag })) };
  }

  async candidates(u: AuthUser, roomId: string) {
    const c = await this.ctx(u, roomId);
    const [s, joined] = await Promise.all([
      this.staff(),
      this.prisma.chatMember.findMany({
        where: { roomId, joined: true },
        select: { userId: true },
      }),
    ]);
    const on = new Set(joined.map((j) => j.userId));
    const isProject = c.room.kind === 'PROJECT';
    return {
      candidates: s.map((x) => ({
        id: x.id,
        name: x.name,
        tag: x.tag,
        joined: on.has(x.id),
        canView: !isProject || x.canViewProject,
        me: x.id === u.id,
      })),
    };
  }

  async participants(u: AuthUser, roomId: string, d: ParticipantsDto) {
    this.mustWrite(u);
    const c = await this.ctx(u, roomId);
    if (c.readOnly) throw new BadRequestException(c.readOnly);
    const add = [...new Set(d.add ?? [])];
    const remove = [...new Set(d.remove ?? [])].filter((x) => !add.includes(x));
    if (!add.length && !remove.length) return this.room(u, roomId);
    if (add.length) {
      const s = new Map((await this.staff()).map((x) => [x.id, x]));
      const bad = add.filter((id) => !s.get(id));
      if (bad.length)
        throw new BadRequestException(
          '부를 수 없는 사람이 있어요. 목록을 새로 열어 주세요.',
        );
      if (
        c.room.kind === 'PROJECT' &&
        add.some((id) => !s.get(id)!.canViewProject)
      )
        throw new BadRequestException(
          '이 현장을 볼 수 없는 사람은 부를 수 없어요.',
        );
    }
    await this.prisma.$transaction([
      ...add.map((userId) =>
        this.prisma.chatMember.upsert({
          where: { roomId_userId: { roomId, userId } },
          create: {
            roomId,
            userId,
            joined: true,
            addedBy: u.id,
            readAt: new Date(),
          },
          update: { joined: true, addedBy: u.id },
        }),
      ),
      this.prisma.chatMember.updateMany({
        where: { roomId, userId: { in: remove } },
        data: { joined: false, pinned: false },
      }),
    ]);
    await this.audit.log({
      actor: u,
      action: 'chat.participants',
      target: 'ChatRoom',
      targetId: roomId,
      diff: { add, remove },
    });
    return this.room(u, roomId);
  }

  /* ───────── 방 만들기 · 바꾸기 ───────── */

  async create(u: AuthUser, d: RoomCreateDto) {
    this.mustWrite(u);
    const name = d.name.trim();
    if (!name) throw new BadRequestException('대화방 이름을 넣어 주세요.');
    const s = new Set((await this.staff()).map((x) => x.id));
    const others = [...new Set(d.userIds ?? [])].filter((id) => id !== u.id);
    if (others.some((id) => !s.has(id)))
      throw new BadRequestException(
        '부를 수 없는 사람이 있어요. 목록을 새로 열어 주세요.',
      );
    const now = new Date();
    const room = await this.prisma.chatRoom.create({
      data: {
        kind: 'GENERAL',
        name,
        createdBy: u.id,
        members: {
          create: [
            { userId: u.id, joined: true, readAt: now, addedBy: u.id },
            ...others.map((userId) => ({
              userId,
              joined: true,
              addedBy: u.id,
            })),
          ],
        },
      },
    });
    await this.audit.log({
      actor: u,
      action: 'chat.room.create',
      target: 'ChatRoom',
      targetId: room.id,
      diff: { kind: 'GENERAL', name, members: others.length + 1 },
    });
    return this.room(u, room.id);
  }

  /** 현장 채팅방: 없으면 만든다. 만들 때 현장 담당자를 참여자로 넣는다 */
  async byProject(u: AuthUser, projectId: string, join: boolean) {
    if (!this.canViewProjects(u))
      throw new ForbiddenException('이 현장을 볼 수 없어 대화도 볼 수 없어요.');
    let room = await this.prisma.chatRoom.findUnique({ where: { projectId } });
    if (!room) {
      const p = await this.prisma.project.findFirst({
        where: { id: projectId, deletedAt: null },
        select: { id: true, name: true, managerId: true, managerIds: true },
      });
      if (!p) throw new NotFoundException('현장을 찾지 못했어요.');
      const s = new Map((await this.staff()).map((x) => [x.id, x]));
      const managers = [
        ...new Set([...(p.managerIds ?? []), p.managerId]),
      ].filter((id): id is string => !!id && !!s.get(id)?.canViewProject);
      try {
        room = await this.prisma.chatRoom.create({
          data: {
            kind: 'PROJECT',
            projectId,
            createdBy: u.id,
            members: {
              create: managers.map((userId) => ({
                userId,
                joined: true,
                addedBy: u.id,
              })),
            },
          },
        });
        await this.audit.log({
          actor: u,
          action: 'chat.room.create',
          target: 'ChatRoom',
          targetId: room.id,
          diff: { kind: 'PROJECT', projectId, members: managers.length },
        });
      } catch (e) {
        // 둘이 같이 열면 한쪽은 이미 만들어진 방을 쓴다
        if (
          !(e instanceof Prisma.PrismaClientKnownRequestError) ||
          e.code !== 'P2002'
        )
          throw e;
        room = await this.prisma.chatRoom.findUnique({ where: { projectId } });
        if (!room) throw e;
      }
    }
    if (join) return this.join(u, room.id);
    return this.room(u, room.id);
  }

  /** 아직 채팅방이 없는 현장 (휴지통 제외) */
  async startable(u: AuthUser) {
    if (!this.canViewProjects(u)) return { projects: [] };
    const have = await this.prisma.chatRoom.findMany({
      where: { kind: 'PROJECT', projectId: { not: null } },
      select: { projectId: true },
    });
    const ps = await this.prisma.project.findMany({
      where: {
        deletedAt: null,
        id: { notIn: have.map((h) => h.projectId!) },
      },
      select: { id: true, name: true, status: true, colorKey: true },
      orderBy: [{ updatedAt: 'desc' }],
      take: 500,
    });
    return {
      projects: ps.map((p) => ({
        projectId: p.id,
        name: p.name,
        status: p.status,
        colorKey: p.colorKey,
      })),
    };
  }

  async rename(u: AuthUser, roomId: string, name: string) {
    this.mustWrite(u);
    const c = await this.ctx(u, roomId);
    if (c.room.kind !== 'GENERAL')
      throw new BadRequestException('현장 채팅방 이름은 현장 이름을 따라가요.');
    if (c.readOnly) throw new BadRequestException(c.readOnly);
    const next = name.trim();
    if (!next) throw new BadRequestException('대화방 이름을 넣어 주세요.');
    await this.prisma.chatRoom.update({
      where: { id: roomId },
      data: { name: next },
    });
    await this.audit.log({
      actor: u,
      action: 'chat.room.rename',
      target: 'ChatRoom',
      targetId: roomId,
      diff: { from: c.room.name, to: next },
    });
    return this.room(u, roomId);
  }

  async archive(u: AuthUser, roomId: string, archived: boolean) {
    this.mustWrite(u);
    const c = await this.ctx(u, roomId);
    if (c.room.kind !== 'GENERAL')
      throw new BadRequestException(
        '현장 채팅방은 보관할 수 없어요. 현장을 휴지통에 넣으면 함께 보관돼요.',
      );
    if (c.room.archived !== archived) {
      await this.prisma.chatRoom.update({
        where: { id: roomId },
        data: archived
          ? { archived: true, archivedAt: new Date(), archivedBy: u.id }
          : { archived: false, archivedAt: null, archivedBy: null },
      });
      await this.audit.log({
        actor: u,
        action: archived ? 'chat.room.archive' : 'chat.room.restore',
        target: 'ChatRoom',
        targetId: roomId,
      });
    }
    return this.room(u, roomId);
  }

  async join(u: AuthUser, roomId: string) {
    const c = await this.ctx(u, roomId);
    if (c.readOnly) throw new BadRequestException(c.readOnly);
    await this.prisma.chatMember.upsert({
      where: { roomId_userId: { roomId, userId: u.id } },
      create: {
        roomId,
        userId: u.id,
        joined: true,
        readAt: new Date(),
        addedBy: u.id,
      },
      update: { joined: true, joinedAt: c.me?.joined ? undefined : new Date() },
    });
    return this.room(u, roomId);
  }

  async leave(u: AuthUser, roomId: string) {
    const c = await this.ctx(u, roomId);
    if (c.me?.joined)
      await this.prisma.chatMember.update({
        where: { roomId_userId: { roomId, userId: u.id } },
        data: { joined: false, pinned: false },
      });
    return this.room(u, roomId);
  }

  async prefs(u: AuthUser, roomId: string, d: PrefsDto) {
    const c = await this.ctx(u, roomId);
    if (!c.joined)
      throw new BadRequestException('참여한 대화에서만 바꿀 수 있어요.');
    await this.prisma.chatMember.update({
      where: { roomId_userId: { roomId, userId: u.id } },
      data: { pinned: d.pinned, muted: d.muted },
    });
    return this.room(u, roomId);
  }

  /* ───────── 말 보기 ───────── */

  /** 말 → 화면 모양. 지운 말 · 파기한 말은 내용 · 첨부를 비운다 */
  private async views(rows: MsgRow[]) {
    if (!rows.length) return [];
    const replyIds = [
      ...new Set(rows.map((r) => r.replyToId).filter((x): x is string => !!x)),
    ];
    const replies = replyIds.length
      ? await this.prisma.chatMessage.findMany({
          where: { id: { in: replyIds } },
          select: {
            id: true,
            userId: true,
            text: true,
            deletedAt: true,
            redactedAt: true,
            files: { select: { id: true } },
          },
        })
      : [];
    const rmap = new Map(replies.map((r) => [r.id, r]));
    const live = rows.filter((r) => !r.deletedAt && !r.redactedAt);
    const fileIds = live.flatMap((r) => r.files.map((f) => f.fileId));
    const fobjs = fileIds.length
      ? await this.prisma.fileObject.findMany({
          where: { id: { in: fileIds } },
          select: { id: true, key: true },
        })
      : [];
    // 현장 채팅방 파일이 자료실에 남아 있는지 (true 저장됨, false 없음, null 현장방 아님)
    const roomIds = [...new Set(live.map((r) => r.roomId))];
    const [projRooms, saved] = await Promise.all([
      roomIds.length
        ? this.prisma.chatRoom.findMany({
            where: { id: { in: roomIds }, kind: 'PROJECT' },
            select: { id: true },
          })
        : Promise.resolve([] as { id: string }[]),
      fileIds.length
        ? this.prisma.driveDoc.findMany({
            where: {
              fileId: { in: fileIds },
              folder: CHAT_DRIVE_FOLDER,
              deletedAt: null,
            },
            select: { fileId: true },
          })
        : Promise.resolve([] as { fileId: string }[]),
    ]);
    const projRoom = new Set(projRooms.map((r) => r.id));
    const inDrive = new Set(saved.map((d) => d.fileId));
    const [urls, names] = await Promise.all([
      this.files.urls(fobjs),
      this.lib.names([
        ...rows.map((r) => r.userId),
        ...replies.map((r) => r.userId),
      ]),
    ]);
    const name = (id: string | null) =>
      id ? (names[id] ?? '알 수 없음') : null;
    return rows.map((m) => {
      const gone = !!m.deletedAt || !!m.redactedAt;
      const rp = m.replyToId ? rmap.get(m.replyToId) : null;
      return {
        id: m.id,
        roomId: m.roomId,
        userId: m.redactedAt ? null : m.userId,
        name: m.redactedAt ? null : name(m.userId),
        text: gone ? '' : m.text,
        files: gone
          ? []
          : m.files.map((f) => ({
              id: f.fileId,
              name: f.name,
              mime: f.mime,
              size: f.size,
              image: f.image,
              url: urls[f.fileId] ?? null,
              doc: projRoom.has(m.roomId) ? inDrive.has(f.fileId) : null,
            })),
        replyTo:
          gone || !rp
            ? null
            : {
                id: rp.id,
                name: rp.redactedAt ? null : name(rp.userId),
                text: rp.redactedAt
                  ? '파기된 말이에요'
                  : rp.deletedAt
                    ? '지운 말이에요'
                    : rp.text || (rp.files.length ? '사진 · 파일' : ''),
              },
        mentions: gone ? [] : m.mentions,
        edited: !!m.editedAt && !gone,
        deleted: !!m.deletedAt && !m.redactedAt,
        redacted: !!m.redactedAt,
        purgePending: m.purgePending,
        createdAt: m.createdAt.toISOString(),
      };
    });
  }

  private async findMsg(roomId: string, id: string | undefined) {
    if (!id) return null;
    return this.prisma.chatMessage.findFirst({
      where: { id, roomId },
      select: { id: true, seq: true },
    });
  }

  async feed(u: AuthUser, roomId: string, q: FeedQueryDto) {
    const c = await this.ctx(u, roomId);
    const now = new Date();
    let rows: MsgRow[];
    let hasBefore = false;
    let hasAfter = false;
    const around = await this.findMsg(roomId, q.around);
    if (q.around && !around)
      throw new NotFoundException('그 말을 찾지 못했어요. 지워졌을 수 있어요.');
    const before = around ? null : await this.findMsg(roomId, q.before);
    const after = around || before ? null : await this.findMsg(roomId, q.after);
    if (around) {
      const [older, newer] = await Promise.all([
        this.prisma.chatMessage.findMany({
          where: { roomId, seq: { lt: around.seq } },
          include: msgInclude,
          orderBy: { seq: 'desc' },
          take: AROUND + 1,
        }),
        this.prisma.chatMessage.findMany({
          where: { roomId, seq: { gte: around.seq } },
          include: msgInclude,
          orderBy: { seq: 'asc' },
          take: AROUND + 2,
        }),
      ]);
      hasBefore = older.length > AROUND;
      hasAfter = newer.length > AROUND + 1;
      rows = [
        ...older.slice(0, AROUND).reverse(),
        ...newer.slice(0, AROUND + 1),
      ];
    } else if (before) {
      const older = await this.prisma.chatMessage.findMany({
        where: { roomId, seq: { lt: before.seq } },
        include: msgInclude,
        orderBy: { seq: 'desc' },
        take: PAGE + 1,
      });
      hasBefore = older.length > PAGE;
      rows = older.slice(0, PAGE).reverse();
    } else if (after) {
      const newer = await this.prisma.chatMessage.findMany({
        where: { roomId, seq: { gt: after.seq } },
        include: msgInclude,
        orderBy: { seq: 'asc' },
        take: AFTER_PAGE + 1,
      });
      hasAfter = newer.length > AFTER_PAGE;
      rows = newer.slice(0, AFTER_PAGE);
    } else {
      const latest = await this.prisma.chatMessage.findMany({
        where: { roomId },
        include: msgInclude,
        orderBy: { seq: 'desc' },
        take: PAGE + 1,
      });
      hasBefore = latest.length > PAGE;
      rows = latest.slice(0, PAGE).reverse();
    }

    // 받아 간 뒤로 고쳐지거나 지워진 말
    let changed: MsgRow[] = [];
    const since = q.since ? new Date(q.since) : null;
    if (since && !Number.isNaN(since.getTime()) && !around && !before) {
      const got = new Set(rows.map((r) => r.id));
      changed = (
        await this.prisma.chatMessage.findMany({
          where: { roomId, updatedAt: { gt: since } },
          include: msgInclude,
          orderBy: { seq: 'asc' },
          take: 200,
        })
      ).filter((r) => !got.has(r.id));
    }

    // 읽은 자리: 참여하지 않고 읽기만 해도 남긴다
    const prevRead = c.me?.readAt ?? null;
    if (q.seen === '1' && !around) {
      await this.prisma.chatMember.upsert({
        where: { roomId_userId: { roomId, userId: u.id } },
        create: { roomId, userId: u.id, joined: false, readAt: now },
        update: { readAt: now },
      });
    }

    const [room, messages, changedViews, readers] = await Promise.all([
      this.info(u, c),
      this.views(rows),
      this.views(changed),
      this.readers(roomId, u.id, q.seen === '1' && !around ? now : null),
    ]);
    return {
      room,
      messages,
      changed: changedViews,
      readers,
      hasBefore,
      hasAfter,
      prevRead: prevRead?.toISOString() ?? null,
      now: now.toISOString(),
    };
  }

  /** 참여한 사람과 어디까지 읽었는지 (말마다 안 읽은 사람 수 · @부르기 목록) */
  private async readers(roomId: string, myId: string, myRead: Date | null) {
    const ms = await this.prisma.chatMember.findMany({
      where: { roomId, joined: true },
      select: { userId: true, readAt: true, joinedAt: true },
    });
    const names = await this.lib.names(ms.map((m) => m.userId));
    return ms
      .filter((m) => names[m.userId])
      .map((m) => ({
        userId: m.userId,
        name: names[m.userId],
        readAt: (m.userId === myId && myRead
          ? myRead
          : (m.readAt ?? m.joinedAt)
        ).toISOString(),
      }));
  }

  /* ───────── 말 보내기 · 고치기 · 지우기 · 파기 ───────── */

  private cantWrite(c: Ctx) {
    return new ForbiddenException(
      c.readOnly ??
        (c.joined
          ? '읽기 권한이라 말을 보낼 수 없어요.'
          : '참여한 뒤에 말을 보낼 수 있어요.'),
    );
  }

  private async mentionsOf(roomId: string, text: string) {
    if (!text.includes('@')) return [];
    const ms = await this.prisma.chatMember.findMany({
      where: { roomId, joined: true },
      select: { userId: true },
    });
    const names = await this.lib.names(ms.map((m) => m.userId));
    return parseMentions(
      text,
      Object.entries(names).map(([id, name]) => ({ id, name })),
    );
  }

  async send(u: AuthUser, roomId: string, d: SendDto) {
    const c = await this.ctx(u, roomId);
    if (!c.canWrite) throw this.cantWrite(c);
    const text = (d.text ?? '').trim();
    const fileIds = [...new Set(d.fileIds ?? [])];
    if (!text && !fileIds.length)
      throw new BadRequestException('보낼 말이나 파일을 넣어 주세요.');
    await this.lib.ownFiles(u, fileIds);
    const fobjs = fileIds.length
      ? await this.prisma.fileObject.findMany({
          where: { id: { in: fileIds } },
          select: { id: true, name: true, mime: true, size: true },
        })
      : [];
    if (
      fileIds.length &&
      (await this.prisma.chatAttachment.count({
        where: { fileId: { in: fileIds } },
      }))
    )
      throw new BadRequestException(
        '이미 보낸 파일이 있어요. 다시 올려 주세요.',
      );
    const fmap = new Map(fobjs.map((f) => [f.id, f]));
    if (d.replyToId) {
      const r = await this.findMsg(roomId, d.replyToId);
      if (!r) throw new BadRequestException('답장할 말을 찾지 못했어요.');
    }
    const mentions = (await this.mentionsOf(roomId, text)).filter(
      (id) => id !== u.id,
    );
    const now = new Date();
    const msg = await this.prisma.$transaction(async (tx) => {
      const m = await tx.chatMessage.create({
        data: {
          roomId,
          userId: u.id,
          text,
          replyToId: d.replyToId ?? null,
          mentions,
          createdAt: now,
          files: {
            create: fileIds.map((id, i) => {
              const f = fmap.get(id)!;
              return {
                roomId,
                fileId: id,
                name: f.name,
                mime: f.mime,
                size: f.size,
                image: f.mime.startsWith('image/'),
                sort: i,
                createdAt: now,
              };
            }),
          },
        },
        include: msgInclude,
      });
      await tx.chatRoom.update({
        where: { id: roomId },
        data: { lastMessageAt: now },
      });
      await tx.chatMember.update({
        where: { roomId_userId: { roomId, userId: u.id } },
        data: { readAt: now },
      });
      return m;
    });
    if (fileIds.length) await this.backup(u, c.room, msg.files);
    return { message: (await this.views([msg]))[0] };
  }

  /** 현장 채팅방 파일은 현장 자료실 '채팅방 백업' 칸에도 둔다. 실패해도 말은 보낸다 */
  private async backup(
    u: AuthUser,
    room: ChatRoom,
    files: { fileId: string; name: string }[],
  ) {
    if (room.kind !== 'PROJECT' || !room.projectId) return;
    try {
      const p = await this.prisma.project.findUnique({
        where: { id: room.projectId },
        select: { deletedAt: true },
      });
      if (!p || p.deletedAt) return;
      await this.prisma.driveDoc.createMany({
        data: files.map((f) => ({
          projectId: room.projectId!,
          fileId: f.fileId,
          folder: CHAT_DRIVE_FOLDER,
          title: f.name,
          by: u.id,
        })),
      });
    } catch (e) {
      this.logger.warn(
        `채팅 파일 자료실 저장 실패 ${room.id}: ${(e as Error).message}`,
      );
    }
  }

  private async mine(u: AuthUser, id: string) {
    const m = await this.prisma.chatMessage.findUnique({
      where: { id },
      include: msgInclude,
    });
    if (!m) throw new NotFoundException('말을 찾지 못했어요.');
    const c = await this.ctx(u, m.roomId);
    return { m, c };
  }

  async edit(u: AuthUser, id: string, text: string) {
    const { m, c } = await this.mine(u, id);
    if (m.userId !== u.id)
      throw new ForbiddenException('내가 보낸 말만 고칠 수 있어요.');
    if (m.deletedAt || m.redactedAt)
      throw new BadRequestException('지운 말은 고칠 수 없어요.');
    if (!c.canWrite) throw this.cantWrite(c);
    const next = text.trim();
    if (!next) throw new BadRequestException('고칠 말을 넣어 주세요.');
    if (next === m.text) return { message: (await this.views([m]))[0] };
    const mentions = (await this.mentionsOf(m.roomId, next)).filter(
      (x) => x !== u.id,
    );
    const row = await this.prisma.chatMessage.update({
      where: { id },
      data: { text: next, mentions, editedAt: new Date() },
      include: msgInclude,
    });
    return { message: (await this.views([row]))[0] };
  }

  /** 지우기: 쓴 사람이. 기록은 남기고 화면에서는 '지운 말' 로 보인다 (파기는 따로) */
  async remove(u: AuthUser, id: string) {
    const { m, c } = await this.mine(u, id);
    if (m.userId !== u.id)
      throw new ForbiddenException('내가 보낸 말만 지울 수 있어요.');
    if (!c.canWrite) throw this.cantWrite(c);
    if (m.deletedAt || m.redactedAt)
      return { message: (await this.views([m]))[0] };
    const row = await this.prisma.chatMessage.update({
      where: { id },
      data: { deletedAt: new Date() },
      include: msgInclude,
    });
    return { message: (await this.views([row]))[0] };
  }

  /**
   * 파기: 내용 · 이름 · 첨부를 되돌릴 수 없게 지운다(개인정보 등). 대표만.
   * 저장소 파일을 다 못 지우면 purgePending 으로 남겨 다시 부를 수 있게 한다
   */
  async redact(u: AuthUser, id: string) {
    const { m } = await this.mine(u, id);
    if (!(await this.canRedact(u)))
      throw new ForbiddenException('파기는 대표만 할 수 있어요.');
    if (m.redactedAt && !m.purgePending)
      return { message: (await this.views([m]))[0], filesLeft: 0 };
    const fileIds = m.files.map((f) => f.fileId);
    let filesLeft = 0;
    if (fileIds.length) {
      try {
        await this.files.remove(fileIds);
        await this.prisma.chatAttachment.deleteMany({
          where: { messageId: id },
        });
      } catch (e) {
        filesLeft = fileIds.length;
        this.logger.warn(`채팅 첨부 파기 실패 ${id}: ${(e as Error).message}`);
      }
    }
    const row = await this.prisma.chatMessage.update({
      where: { id },
      data: {
        text: '',
        mentions: [],
        userId: null,
        redactedAt: m.redactedAt ?? new Date(),
        redactedBy: u.id,
        purgePending: filesLeft > 0,
      },
      include: msgInclude,
    });
    await this.audit.log({
      actor: u,
      action: 'chat.message.redact',
      target: 'ChatMessage',
      targetId: id,
      diff: {
        roomId: m.roomId,
        authorId: m.userId,
        files: fileIds.length,
        filesLeft,
      },
    });
    return { message: (await this.views([row]))[0], filesLeft };
  }

  /* ───────── 파일 ───────── */

  /** 올릴 자리: 저장소 chat/ 아래. 올린 뒤 보낼 때 fileIds 로 붙인다 */
  async upload(u: AuthUser, d: ChatUploadDto) {
    this.mustWrite(u);
    const r = await this.files.upload(u, d, 'chat');
    return { ...r, local: false };
  }

  /** 파일 열기 주소 (그때그때 새로 서명) */
  async fileUrl(u: AuthUser, fileId: string) {
    const att = await this.prisma.chatAttachment.findFirst({
      where: { fileId },
      include: {
        message: {
          select: { roomId: true, deletedAt: true, redactedAt: true },
        },
      },
    });
    if (att) {
      await this.ctx(u, att.message.roomId);
      if (att.message.deletedAt || att.message.redactedAt)
        return { url: null, name: att.name, image: att.image };
    }
    const f = await this.prisma.fileObject.findUnique({
      where: { id: fileId },
      select: { id: true, key: true, name: true, mime: true, uploadedBy: true },
    });
    if (!f || (!att && f.uploadedBy !== u.id))
      throw new NotFoundException('파일을 찾지 못했어요. 지워졌을 수 있어요.');
    const urls = await this.files.urls([f]);
    return {
      url: urls[f.id] ?? null,
      name: att?.name ?? f.name,
      image: f.mime.startsWith('image/'),
    };
  }

  /** 사진 모아보기 (새것부터) */
  async photos(u: AuthUser, roomId: string, before?: string) {
    await this.ctx(u, roomId);
    const where = {
      roomId,
      image: true,
      message: { deletedAt: null, redactedAt: null },
    } satisfies Prisma.ChatAttachmentWhereInput;
    const cur = before
      ? await this.prisma.chatAttachment.findFirst({
          where: { id: before, roomId },
          select: { id: true },
        })
      : null;
    const rows = await this.prisma.chatAttachment.findMany({
      where,
      include: { message: { select: { userId: true } } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      ...(cur ? { cursor: { id: cur.id }, skip: 1 } : {}),
      take: PHOTO_PAGE + 1,
    });
    const page = rows.slice(0, PHOTO_PAGE);
    const fobjs = await this.prisma.fileObject.findMany({
      where: { id: { in: page.map((p) => p.fileId) } },
      select: { id: true, key: true },
    });
    const [urls, names] = await Promise.all([
      this.files.urls(fobjs),
      this.lib.names(page.map((p) => p.message.userId)),
    ]);
    const hasMore = rows.length > PHOTO_PAGE;
    return {
      photos: page.map((p) => ({
        id: p.id,
        messageId: p.messageId,
        name: p.name,
        by: p.message.userId ? (names[p.message.userId] ?? '') : '',
        url: urls[p.fileId] ?? null,
        createdAt: p.createdAt.toISOString(),
      })),
      hasMore,
      nextBefore: hasMore ? (page[page.length - 1]?.id ?? null) : null,
    };
  }

  /* ───────── 찾기 · 내보내기 ───────── */

  private async whoMatch(q: string) {
    const us = await this.prisma.user.findMany({
      where: { name: { contains: q, mode: 'insensitive' } },
      select: { id: true },
      take: 50,
    });
    return us.map((x) => x.id);
  }

  /** 한 방 안에서 찾기: 대화(talk) 또는 사진 · 파일(files) */
  async searchRoom(u: AuthUser, roomId: string, d: RoomSearchDto) {
    await this.ctx(u, roomId);
    const q = d.q.trim();
    if (!q) return { results: [], hasMore: false };
    const who = await this.whoMatch(q);
    const before = await this.findMsg(roomId, d.before);
    const base: Prisma.ChatMessageWhereInput = {
      roomId,
      deletedAt: null,
      redactedAt: null,
      ...(before ? { seq: { lt: before.seq } } : {}),
    };
    const where: Prisma.ChatMessageWhereInput =
      d.tab === 'files'
        ? {
            ...base,
            files: { some: {} },
            OR: [
              {
                files: { some: { name: { contains: q, mode: 'insensitive' } } },
              },
              { text: { contains: q, mode: 'insensitive' } },
              ...(who.length ? [{ userId: { in: who } }] : []),
            ],
          }
        : {
            ...base,
            OR: [
              { text: { contains: q, mode: 'insensitive' } },
              ...(who.length ? [{ userId: { in: who } }] : []),
            ],
          };
    const rows = await this.prisma.chatMessage.findMany({
      where,
      include: msgInclude,
      orderBy: { seq: 'desc' },
      take: FIND_PAGE + 1,
    });
    const page = rows.slice(0, FIND_PAGE);
    const names = await this.lib.names(page.map((r) => r.userId));
    return {
      results: page.map((r) => ({
        id: r.id,
        name: r.userId ? (names[r.userId] ?? '알 수 없음') : '',
        text: r.text,
        files: r.files.map((f) => ({ name: f.name, image: f.image })),
        createdAt: r.createdAt.toISOString(),
      })),
      hasMore: rows.length > FIND_PAGE,
    };
  }

  /** 볼 수 있는 모든 방에서 찾기 (최근 50개) */
  async search(u: AuthUser, qRaw: string) {
    const q = qRaw.trim();
    if (!q) return { results: [] };
    const rooms = await this.visibleRooms(u);
    if (!rooms.length) return { results: [] };
    const rmap = new Map(rooms.map((c) => [c.room.id, c]));
    const who = await this.whoMatch(q);
    const rows = await this.prisma.chatMessage.findMany({
      where: {
        roomId: { in: [...rmap.keys()] },
        deletedAt: null,
        redactedAt: null,
        OR: [
          { text: { contains: q, mode: 'insensitive' } },
          { files: { some: { name: { contains: q, mode: 'insensitive' } } } },
          ...(who.length ? [{ userId: { in: who } }] : []),
        ],
      },
      include: msgInclude,
      orderBy: { seq: 'desc' },
      take: 50,
    });
    const names = await this.lib.names(rows.map((r) => r.userId));
    return {
      results: rows.map((r) => {
        const c = rmap.get(r.roomId)!;
        return {
          id: r.id,
          roomId: r.roomId,
          roomName: c.name,
          roomKind: c.room.kind as 'PROJECT' | 'GENERAL',
          name: r.userId ? (names[r.userId] ?? '알 수 없음') : '',
          text: previewText(r.text, r.files),
          createdAt: r.createdAt.toISOString(),
        };
      }),
    };
  }

  /** 대화 전체를 글 파일로 (지운 말 · 파기한 말은 자리만) */
  async export(u: AuthUser, roomId: string) {
    const c = await this.ctx(u, roomId);
    const rows = await this.prisma.chatMessage.findMany({
      where: { roomId },
      include: msgInclude,
      orderBy: { seq: 'asc' },
      take: EXPORT_MAX,
    });
    const names = await this.lib.names(rows.map((r) => r.userId));
    const now = new Date();
    const text = exportText(
      c.name,
      rows.map((r) => ({
        at: r.createdAt,
        name: r.userId ? (names[r.userId] ?? '알 수 없음') : null,
        text: r.text,
        files: r.files.map((f) => f.name),
        deleted: !!r.deletedAt,
        redacted: !!r.redactedAt,
        edited: !!r.editedAt,
      })),
      now,
    );
    await this.audit.log({
      actor: u,
      action: 'chat.export',
      target: 'ChatRoom',
      targetId: roomId,
      diff: { count: rows.length },
    });
    return { filename: exportName(c.name, now), text, count: rows.length };
  }
}
