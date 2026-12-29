import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
} from '@nestjs/common';
import { CurrentUser, Menu, Public } from '../../auth/auth.decorators';
import type { AuthUser } from '../../auth/auth.types';
import { InviteService } from './invite.service';
import {
  AcceptDto,
  ApprovalDto,
  IdsDto,
  ImportDto,
  InviteDto,
  JobRoleCreateDto,
  JobRolePatchDto,
  LinkDto,
  LinkSettingDto,
  MemberPatchDto,
  OrderDto,
  OrgDto,
  PasswordDto,
  ProjectTeamDto,
  RolePermsDto,
  TeamCreateDto,
  TeamPatchDto,
  VendorPeopleDto,
  VendorSaveDto,
  VendorReportDto,
} from './team.dto';
import { UploadDto } from '../../files/files.dto';
import { mustAccess } from '../board/board-lib';
import { TeamService } from './team.service';
import { VendorReportService } from './vendor-report.service';
import { VendorTeamService } from './vendor-team.service';

/**
 * 팀 관리 (메뉴 team): 팀원 · 직무 · 팀 · 초대 · 협력팀 · 거래처.
 * 메뉴 권한 위에 팀 권한(TEAM_PERMS: team.invite · team.assign · team.reset · team.teams)은 서비스가 한 번 더 본다.
 * 조직 · 직급별 권한 · 승인 설정은 대표 · 총괄매니저만 (서비스에서 확인).
 */
@Controller('api/v1/team')
export class TeamController {
  constructor(
    private readonly team: TeamService,
    private readonly invites: InviteService,
    private readonly reports: VendorReportService,
    private readonly vendors: VendorTeamService,
  ) {}

  @Get('overview')
  @Menu('team', 'READ')
  overview(@CurrentUser() u: AuthUser) {
    return this.team.overview(u);
  }

  /* ── 팀원 ── */

  @Put('members/order')
  @Menu('team', 'WRITE')
  order(@CurrentUser() u: AuthUser, @Body() d: OrderDto) {
    return this.team.order(u, d.ids);
  }

  @Patch('members/:id')
  @Menu('team', 'WRITE')
  patchMember(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: MemberPatchDto,
  ) {
    return this.team.patchMember(u, id, d);
  }

  @Post('members/:id/leave')
  @HttpCode(200)
  @Menu('team', 'WRITE')
  leave(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.team.leave(u, id);
  }

  @Post('members/:id/password')
  @HttpCode(200)
  @Menu('team', 'WRITE')
  password(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: PasswordDto,
  ) {
    return this.team.password(u, id, d.password);
  }

  /* ── 조직 · 승인 · 권한 ── */

  @Put('org')
  @Menu('team', 'WRITE')
  org(@CurrentUser() u: AuthUser, @Body() d: OrgDto) {
    return this.team.setOrg(u, d.enabled);
  }

  @Put('approval')
  @Menu('team', 'WRITE')
  approval(@CurrentUser() u: AuthUser, @Body() d: ApprovalDto) {
    return this.team.setApproval(u, d);
  }

  @Put('role-perms')
  @Menu('team', 'WRITE')
  rolePerms(@CurrentUser() u: AuthUser, @Body() d: RolePermsDto) {
    return this.team.setRolePerms(u, d.perms);
  }

  @Post('role-perms/undo')
  @HttpCode(200)
  @Menu('team', 'WRITE')
  undoRolePerms(@CurrentUser() u: AuthUser) {
    return this.team.undoRolePerms(u);
  }

  /* ── 직무 ── */

  @Post('job-roles')
  @Menu('team', 'WRITE')
  addJob(@CurrentUser() u: AuthUser, @Body() d: JobRoleCreateDto) {
    return this.team.addJobRole(u, d);
  }

  @Patch('job-roles/:id')
  @Menu('team', 'WRITE')
  patchJob(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: JobRolePatchDto,
  ) {
    return this.team.patchJobRole(u, id, d);
  }

  @Delete('job-roles/:id')
  @Menu('team', 'WRITE')
  removeJob(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.team.removeJobRole(u, id);
  }

  /* ── 팀 · 현장 배정 ── */

  @Post('teams')
  @Menu('team', 'WRITE')
  addTeam(@CurrentUser() u: AuthUser, @Body() d: TeamCreateDto) {
    return this.team.addTeam(u, d);
  }

  @Patch('teams/:id')
  @Menu('team', 'WRITE')
  patchTeam(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: TeamPatchDto,
  ) {
    return this.team.patchTeam(u, id, d);
  }

  @Delete('teams/:id')
  @Menu('team', 'WRITE')
  removeTeam(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.team.removeTeam(u, id);
  }

  @Get('project-teams')
  @Menu('team', 'READ')
  projectTeams() {
    return this.team.projectTeams();
  }

  @Put('project-teams/:id')
  @Menu('team', 'WRITE')
  setProjectTeam(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: ProjectTeamDto,
  ) {
    return this.team.setProjectTeam(u, id, d.teamId);
  }

  /* ── 초대 ── */

  @Post('invites')
  @Menu('team', 'WRITE')
  invite(@CurrentUser() u: AuthUser, @Body() d: InviteDto) {
    return this.invites.create(u, d);
  }

  @Post('invites/:id/resend')
  @HttpCode(200)
  @Menu('team', 'WRITE')
  resend(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.invites.resend(u, id);
  }

  @Delete('invites/:id')
  @Menu('team', 'WRITE')
  removeInvite(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.invites.remove(u, id);
  }

  /** 초대받은 사람이 여는 화면 (admin /login/join/:token, 로그인 없음) */
  @Get('invites/open/:token')
  @Public()
  openInvite(@Param('token') token: string) {
    return this.invites.open(token);
  }

  @Post('invites/open/:token/accept')
  @HttpCode(200)
  @Public()
  accept(@Param('token') token: string, @Body() d: AcceptDto) {
    return this.invites.accept(token, d);
  }

  /* ── 협력팀 · 거래처 ── */

  @Get('vendors')
  @Menu('team', 'READ')
  vendorList(@CurrentUser() u: AuthUser) {
    return this.vendors.list(u);
  }

  @Post('vendors')
  @Menu('team', 'WRITE')
  vendorCreate(@CurrentUser() u: AuthUser, @Body() d: VendorSaveDto) {
    return this.vendors.create(u, d);
  }

  @Post('vendors/import')
  @HttpCode(200)
  @Menu('team', 'WRITE')
  vendorImport(@CurrentUser() u: AuthUser, @Body() d: ImportDto) {
    return this.vendors.importRows(u, d);
  }

  @Post('vendors/remove')
  @HttpCode(200)
  @Menu('team', 'WRITE')
  vendorRemove(@CurrentUser() u: AuthUser, @Body() d: IdsDto) {
    return this.vendors.remove(u, d.ids);
  }

  @Put('vendors/link-setting')
  @Menu('team', 'WRITE')
  linkSetting(@CurrentUser() u: AuthUser, @Body() d: LinkSettingDto) {
    return this.vendors.setPhoneMode(u, d.phoneMode);
  }

  @Patch('vendors/:id')
  @Menu('team', 'WRITE')
  vendorUpdate(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: VendorSaveDto,
  ) {
    return this.vendors.update(u, id, d);
  }

  @Put('vendors/:id/members')
  @Menu('team', 'WRITE')
  vendorPeople(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: VendorPeopleDto,
  ) {
    return this.vendors.setPeople(u, id, d);
  }

  @Get('vendors/:id/link')
  @Menu('team', 'READ')
  link(@Param('id') id: string) {
    return this.vendors.link(id);
  }

  @Put('vendors/:id/link')
  @Menu('team', 'WRITE')
  setLink(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body() d: LinkDto,
  ) {
    return this.vendors.setLink(u, id, d);
  }

  @Post('vendors/:id/link/send')
  @HttpCode(200)
  @Menu('team', 'WRITE')
  sendLink(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.vendors.sendLink(u, id);
  }

  /** 협력팀 일정 모아보기 (landing /v/:token, 로그인 없음) */
  @Get('vendor-view/:token')
  @Public()
  vendorView(@Param('token') token: string) {
    return this.vendors.view(token);
  }

  /** 협력팀이 보고에 붙일 사진 올릴 자리 (사진만) */
  @Post('vendor-view/:token/upload')
  @Public()
  vendorUpload(@Param('token') token: string, @Body() d: UploadDto) {
    return this.reports.upload(token, d);
  }

  /** 협력팀 보고: 작업 완료 · 사진 · 메모 (현장 담당에게 알림) */
  @Post('vendor-view/:token/tasks/:taskId/report')
  @Public()
  vendorReport(
    @Param('token') token: string,
    @Param('taskId') taskId: string,
    @Body() d: VendorReportDto,
  ) {
    return this.reports.report(token, taskId, d);
  }

  /** 콘솔 공정 상세: 협력팀 보고 (열면 읽음) */
  @Get('vendor-reports/:taskId')
  vendorReports(@CurrentUser() u: AuthUser, @Param('taskId') taskId: string) {
    mustAccess(u, ['sched', 'proj'], 'READ');
    return this.reports.forTask(taskId);
  }
}
