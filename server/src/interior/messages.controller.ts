import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import type { MsgKind } from '@the-besir/shared';
import { CurrentUser, Menu } from '../auth/auth.decorators';
import type { AuthUser } from '../auth/auth.types';
import {
  DraftQueryDto,
  MsgKindDto,
  OfficeMsgsQueryDto,
  SendMessageDto,
} from './messages.dto';
import { MessagesService } from './messages.service';

/** 문자 · 알림톡 (솔라피). 종류마다 필요한 메뉴 WRITE 는 서비스에서 본다 */
@Controller('api/v1/messages')
export class MessagesController {
  constructor(private readonly messages: MessagesService) {}

  @Get('draft')
  draft(@CurrentUser() u: AuthUser, @Query() q: DraftQueryDto) {
    return this.messages.draft(u, q.kind as MsgKind, q.ref);
  }

  @Get('vendors')
  vendors(@CurrentUser() u: AuthUser) {
    return this.messages.vendorsUpcoming(u);
  }

  /** 솔라피에서 승인된 알림톡 템플릿과, 서비스가 찾는데 없는 이름 */
  @Get('templates')
  @Menu('conn', 'READ')
  templates() {
    return this.messages.templates();
  }

  @Post()
  send(@CurrentUser() u: AuthUser, @Body() d: SendMessageDto) {
    return this.messages.send(u, d);
  }

  @Post(':id/withdraw')
  @HttpCode(200)
  withdraw(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.messages.withdraw(u, id);
  }
}

/** 사무실 > 알림톡 · 문자: 달마다 보낸 기록 · 안내 종류 켜고 끄기(대표 · 총괄) */
@Controller('api/v1/office/msgs')
export class OfficeMsgsController {
  constructor(private readonly messages: MessagesService) {}

  @Get()
  @Menu('office', 'READ')
  list(@CurrentUser() u: AuthUser, @Query() q: OfficeMsgsQueryDto) {
    return this.messages.office(u, q.month);
  }

  @Put('kinds/:kind')
  @Menu('office', 'WRITE')
  setKind(
    @CurrentUser() u: AuthUser,
    @Param('kind') kind: string,
    @Body() d: MsgKindDto,
  ) {
    return this.messages.setKind(u, kind, d.on);
  }
}
