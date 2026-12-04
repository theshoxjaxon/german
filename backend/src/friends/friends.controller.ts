import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser } from '@api/auth/auth.decorators';
import { fail } from '@api/common/http-errors';
import type { UserRow } from '@api/users/users.repository';
import { FriendsService } from './friends.service';

const name = z.string().max(64);
const body = <T extends z.ZodType>(schema: T, v: unknown): z.infer<T> => {
  const r = schema.safeParse(v ?? {});
  if (!r.success) throw fail(400, 'bad_request');
  return r.data;
};
const usernameBody = z.object({ username: name });
const settingsBody = z.object({
  find: z.enum(['all', 'none']).optional(),
  hideActivity: z.boolean().optional(),
  leagueOn: z.boolean().optional(),
  avatarColor: z.number().int().min(0).max(7).optional(),
  displayName: z.string().max(200).optional(),
});

/**
 * The friends layer. Session auth like every route; every answer is `Cache-Control: private, no-store`
 * (set by the middleware in FriendsModule). Friends are named by @username, requests by an opaque id:
 * no user id is ever returned.
 */
@Controller('friends')
export class FriendsController {
  constructor(private readonly friends: FriendsService) {}

  @Get('me') me(@CurrentUser() u: UserRow) { return this.friends.me(u); }
  @Patch('settings') settings(@CurrentUser() u: UserRow, @Body() b: unknown) { return this.friends.updateSettings(u, body(settingsBody, b)); }

  @Post('username/check') @HttpCode(200)
  check(@CurrentUser() u: UserRow, @Body() b: unknown) { return this.friends.usernameAvailable(u, body(usernameBody, b).username); }
  @Put('username') setUsername(@CurrentUser() u: UserRow, @Body() b: unknown) { return this.friends.setUsername(u, body(usernameBody, b).username); }

  @Post('search') @HttpCode(200)
  search(@CurrentUser() u: UserRow, @Body() b: unknown) { return this.friends.search(u, body(usernameBody, b).username); }

  @Get('badge') badge(@CurrentUser() u: UserRow) { return this.friends.badge(u); }
  @Get('requests') requests(@CurrentUser() u: UserRow) { return this.friends.requests(u); }
  @Post('requests') @HttpCode(200)
  request(@CurrentUser() u: UserRow, @Body() b: unknown) { return this.friends.requestByUsername(u, body(usernameBody, b).username); }
  @Post('requests/invite') @HttpCode(200)
  requestViaInvite(@CurrentUser() u: UserRow, @Body() b: unknown) { return this.friends.requestByInvite(u, body(z.object({ code: z.string().max(200).optional() }), b).code); }
  @Post('requests/:id/accept') @HttpCode(200) accept(@CurrentUser() u: UserRow, @Param('id') id: string) { return this.friends.accept(u, id); }
  @Post('requests/:id/decline') @HttpCode(200) decline(@CurrentUser() u: UserRow, @Param('id') id: string) { return this.friends.decline(u, id); }
  @Post('requests/:id/cancel') @HttpCode(200) cancel(@CurrentUser() u: UserRow, @Param('id') id: string) { return this.friends.cancel(u, id); }

  @Get('people') people(@CurrentUser() u: UserRow) { return this.friends.friends(u); }
  @Get('people/:username') profile(@CurrentUser() u: UserRow, @Param('username') n: string) { return this.friends.profile(u, n); }
  @Delete('people/:username') remove(@CurrentUser() u: UserRow, @Param('username') n: string) { return this.friends.removeFriend(u, n); }
  @Put('people/:username/mute') mute(@CurrentUser() u: UserRow, @Param('username') n: string) { return this.friends.setMute(u, n, true); }
  @Delete('people/:username/mute') unmute(@CurrentUser() u: UserRow, @Param('username') n: string) { return this.friends.setMute(u, n, false); }
  @Put('people/:username/cheer') cheer(@CurrentUser() u: UserRow, @Param('username') n: string) { return this.friends.cheer(u, n); }
  @Delete('people/:username/cheer') uncheer(@CurrentUser() u: UserRow, @Param('username') n: string) { return this.friends.uncheer(u, n); }

  @Get('blocks') async blocks(@CurrentUser() u: UserRow) { return this.friends.blocks(u); }
  @Post('blocks') @HttpCode(200) block(@CurrentUser() u: UserRow, @Body() b: unknown) { return this.friends.block(u, body(usernameBody, b).username); }
  @Delete('blocks/:username') unblock(@CurrentUser() u: UserRow, @Param('username') n: string) { return this.friends.unblock(u, n); }

  @Get('declined') declined(@CurrentUser() u: UserRow) { return this.friends.declined(u); }
  @Post('declined/allow') @HttpCode(200) allow(@CurrentUser() u: UserRow, @Body() b: unknown) { return this.friends.allow(u, body(usernameBody, b).username); }

  @Get('feed') feed(@CurrentUser() u: UserRow, @Query('cursor') cursor?: string) { return this.friends.feed(u, cursor); }
  @Get('league') league(@CurrentUser() u: UserRow) { return this.friends.league(u); }

  @Get('invite') invite(@CurrentUser() u: UserRow) { return this.friends.invite(u); }
  @Post('invite/regenerate') @HttpCode(200) regenerate(@CurrentUser() u: UserRow) { return this.friends.invite(u, true); }
  @Post('invite/resolve') @HttpCode(200)
  resolve(@CurrentUser() u: UserRow, @Body() b: unknown) { return this.friends.resolveInvite(u, body(z.object({ code: z.string().max(200) }), b).code); }
}
