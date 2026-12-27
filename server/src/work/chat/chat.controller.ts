import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { AnyUser, CurrentUser, Menu } from '../../auth/auth.decorators';
import type { AuthUser } from '../../auth/auth.types';
import {
  ArchiveDto,
  ByProjectQueryDto,
  ChatUploadDto,
  EditDto,
  FeedQueryDto,
  ParticipantsDto,
  PhotosQueryDto,
  PrefsDto,
  RoomCreateDto,
  RoomRenameDto,
  RoomSearchDto,
  RoomsQueryDto,
  SearchDto,
  SendDto,
} from './chat.dto';
import { ChatService } from './chat.service';

/**
 * 채팅방 (메뉴 chat). 화면이 몇 초마다 GET rooms/:id/messages 로 새 말을 받아 간다.
 * 참여 · 알림 끄기처럼 내 자리만 바꾸는 일은 읽기 권한으로도 된다. 말 보내기는 쓰기 권한 + 참여.
 */
@Controller('api/v1/chat')
export class ChatController {
  constructor(private readonly chat: ChatService) {}

  /* ── 목록 · 요약 ── */

  @Get('rooms')
  @Menu('chat', 'READ')
  rooms(@CurrentUser() u: AuthUser, @Query() q: RoomsQueryDto) {
    return this.chat.rooms(u, q);
  }

  /** 알림 종 · 홈 카드. 채팅 권한이 없으면 빈 값 */
  @Get('summary')
  @AnyUser()
  summary(@CurrentUser() u: AuthUser) {
    return this.chat.summary(u);
  }

  @Get('search')
  @Menu('chat', 'READ')
  search(@CurrentUser() u: AuthUser, @Query() q: SearchDto) {
    return this.chat.search(u, q.q);
  }

  @Get('members')
  @Menu('chat', 'READ')
  members() {
    return this.chat.members();
  }

  @Get('projects/startable')
  @Menu('chat', 'READ')
  startable(@CurrentUser() u: AuthUser) {
    return this.chat.startable(u);
  }

  /* ── 방 ── */

  @Post('rooms')
  @Menu('chat', 'WRITE')
  create(@CurrentUser() u: AuthUser, @Body() d: RoomCreateDto) {
    return this.chat.create(u, d);
  }

  /** 현장 채팅방 열기 (없으면 만든다). ?join=1 이면 바로 참여 */
  @Post('rooms/by-project/:projectId')
  @Menu('chat', 'READ')
  byProject(
    @CurrentUser() u: AuthUser,
    @Param('projectId') projectId: string,
    @Query() q: ByProjectQueryDto,
  ) {
    return this.chat.byProject(u, projectId, q.join === '1');
  }

  @Get('rooms/:id')
  @Menu('chat', 'READ')
  room(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.chat.room(u, id);
  }

  @Patch('rooms/:id')
  @Menu('chat', 'WRITE')
  rename(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: RoomRenameDto,
  ) {
    return this.chat.rename(u, id, d.name);
  }

  @Patch('rooms/:id/prefs')
  @Menu('chat', 'READ')
  prefs(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: PrefsDto,
  ) {
    return this.chat.prefs(u, id, d);
  }

  @Post('rooms/:id/join')
  @Menu('chat', 'READ')
  join(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.chat.join(u, id);
  }

  @Post('rooms/:id/leave')
  @Menu('chat', 'READ')
  leave(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.chat.leave(u, id);
  }

  @Post('rooms/:id/archive')
  @Menu('chat', 'WRITE')
  archive(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: ArchiveDto,
  ) {
    return this.chat.archive(u, id, d.archived);
  }

  @Get('rooms/:id/candidates')
  @Menu('chat', 'READ')
  candidates(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.chat.candidates(u, id);
  }

  @Post('rooms/:id/participants')
  @Menu('chat', 'WRITE')
  participants(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: ParticipantsDto,
  ) {
    return this.chat.participants(u, id, d);
  }

  /* ── 말 ── */

  @Get('rooms/:id/messages')
  @Menu('chat', 'READ')
  feed(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Query() q: FeedQueryDto,
  ) {
    return this.chat.feed(u, id, q);
  }

  @Post('rooms/:id/messages')
  @Menu('chat', 'WRITE')
  send(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: SendDto,
  ) {
    return this.chat.send(u, id, d);
  }

  @Patch('messages/:id')
  @Menu('chat', 'WRITE')
  edit(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: EditDto,
  ) {
    return this.chat.edit(u, id, d.text);
  }

  @Delete('messages/:id')
  @Menu('chat', 'WRITE')
  remove(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.chat.remove(u, id);
  }

  /** 파기 (대표). 남은 파일 정리도 같은 주소로 다시 부른다 */
  @Post('messages/:id/redact')
  @Menu('chat', 'WRITE')
  redact(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.chat.redact(u, id);
  }

  /* ── 사진 · 파일 · 찾기 · 내보내기 ── */

  @Get('rooms/:id/photos')
  @Menu('chat', 'READ')
  photos(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Query() q: PhotosQueryDto,
  ) {
    return this.chat.photos(u, id, q.before);
  }

  @Get('rooms/:id/search')
  @Menu('chat', 'READ')
  searchRoom(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Query() q: RoomSearchDto,
  ) {
    return this.chat.searchRoom(u, id, q);
  }

  @Get('rooms/:id/export')
  @Menu('chat', 'READ')
  export(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.chat.export(u, id);
  }

  /** 첨부 올릴 자리 (브라우저가 받은 주소로 저장소에 바로 올린다) */
  @Post('files')
  @Menu('chat', 'WRITE')
  upload(@CurrentUser() u: AuthUser, @Body() d: ChatUploadDto) {
    return this.chat.upload(u, d);
  }

  @Get('files/:id/url')
  @Menu('chat', 'READ')
  fileUrl(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.chat.fileUrl(u, id);
  }
}
