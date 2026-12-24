// 查询付款结果。凭据（ticket）随付款码一起发给浏览器，里面是加密的学校会话和这一个付款码，
// 所以每次查询只需向学校发送一个请求，浏览器也无法查询其他付款码。
import { ApiError } from './errors.ts';
import { type Card, fetchPayStatus } from './school.ts';
import { openData, sealData } from './sealed.ts';

const TICKET_MS = 2 * 60000;

interface Ticket {
  openid: string;
  code: string;
  cookies: [string, string][];
  expiresAt: number;
}

export async function issueTicket(secret: string, openid: string, card: Card): Promise<string | null> {
  if (!card.code) return null;
  const ticket: Ticket = { openid, code: card.code, cookies: [...card.jar], expiresAt: Date.now() + TICKET_MS };
  const sealed = await sealData(secret, 'ticket', ticket);
  return sealed.length <= 1400 ? sealed : null; // 会话 Cookie 异常大时放弃查询，不影响付款码
}

export async function payStatus(secret: string, sealed: unknown) {
  const ticket = await openData<Ticket>(secret, 'ticket', sealed);
  if (!ticket || Date.now() >= ticket.expiresAt) {
    throw new ApiError(400, 'TICKET_INVALID', '付款码已过期，无法查询付款结果');
  }
  return fetchPayStatus(ticket.openid, ticket.code, new Map(ticket.cookies));
}
