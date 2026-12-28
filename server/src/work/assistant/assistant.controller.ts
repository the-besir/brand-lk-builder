import { Body, Controller, Delete, Get, Param, Post } from '@nestjs/common';
import { AnyUser, CurrentUser } from '../../auth/auth.decorators';
import type { AuthUser } from '../../auth/auth.types';
import { AskDto, AssistantUploadDto } from './assistant.dto';
import { AssistantService } from './assistant.service';

/**
 * AI 비서 (콘솔 오른쪽 아래 버튼). 로그인한 콘솔 사용자 누구나, 고객 계정은 서비스에서 막는다.
 * 대화는 본인 것만 보인다. 자료는 그 사람의 메뉴 권한 안에서만 붙인다.
 */
@Controller('api/v1/assistant')
export class AssistantController {
  constructor(private readonly assistant: AssistantService) {}

  @Get('chats')
  @AnyUser()
  chats(@CurrentUser() u: AuthUser) {
    return this.assistant.chats(u);
  }

  @Get('chats/:id')
  @AnyUser()
  chat(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.assistant.chat(u, id);
  }

  @Delete('chats/:id')
  @AnyUser()
  remove(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.assistant.remove(u, id);
  }

  /** 붙일 그림 올릴 자리 (다른 올리기 주소는 메뉴 권한이 필요해 따로 둔다) */
  @Post('upload')
  @AnyUser()
  upload(@CurrentUser() u: AuthUser, @Body() d: AssistantUploadDto) {
    return this.assistant.upload(u, d);
  }

  @Post('ask')
  @AnyUser()
  ask(@CurrentUser() u: AuthUser, @Body() d: AskDto) {
    return this.assistant.ask(u, d);
  }

  @Post('messages/:id/confirm')
  @AnyUser()
  confirm(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.assistant.confirm(u, id);
  }

  @Post('messages/:id/cancel')
  @AnyUser()
  cancel(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.assistant.cancel(u, id);
  }
}
