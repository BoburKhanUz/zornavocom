import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import { AppException } from '../errors/app-exception';
import { AllExceptionsFilter } from './all-exceptions.filter';

const reportException = jest.fn();
jest.mock('../observability/sentry', () => ({
  reportException: (...a: unknown[]) => reportException(...a),
}));

function host(user?: { id: string }) {
  const reply = {
    status: jest.fn().mockReturnThis(),
    type: jest.fn().mockReturnThis(),
    send: jest.fn().mockReturnThis(),
    headers: jest.fn().mockReturnThis(),
  };
  const request = {
    url: '/auth/otp?phone=998901234567',
    id: 'req-7',
    method: 'POST',
    routeOptions: { url: '/auth/otp' },
    user,
    body: { phone: '+998901234567' },
    headers: { authorization: 'Bearer x' },
  };
  const h = { switchToHttp: () => ({ getResponse: () => reply, getRequest: () => request }) };
  return { h: h as never, reply };
}

describe('AllExceptionsFilter → xatolarni kuzatish', () => {
  const filter = new AllExceptionsFilter(false);
  beforeEach(() => {
    reportException.mockClear();
    jest
      .spyOn((filter as unknown as { logger: { error: () => void } }).logger, 'error')
      .mockImplementation(() => undefined);
  });

  it.each([
    ['BadRequest', new BadRequestException('x')],
    ['NotFound', new NotFoundException()],
    ['Forbidden', new ForbiddenException()],
    ['AppException 409', new AppException(HttpStatus.CONFLICT, 'CONFLICT', 'c')],
    ['Throttler', new ThrottlerException()],
    [
      'Fastify 413',
      Object.assign(new Error('too large'), {
        statusCode: 413,
        code: 'FST_ERR_CTP_BODY_TOO_LARGE',
      }),
    ],
  ])('4xx (%s) yuborilmaydi', (_n, err) => {
    const { h, reply } = host();
    filter.catch(err, h);
    expect(reply.status.mock.calls[0][0]).toBeLessThan(500);
    expect(reportException).not.toHaveBeenCalled();
  });

  it("noma'lum xato (500) — yuboriladi: faqat route/method/status/code, ichki user id, requestId; tana va sarlavhalar yo'q", () => {
    const { h, reply } = host({ id: 'b3c1a0d2-1111-4222-8333-444455556666' });
    const err = new Error('db down');
    filter.catch(err, h);
    expect(reply.status).toHaveBeenCalledWith(500);
    expect(reply.send.mock.calls[0][0]).toEqual({
      statusCode: 500,
      code: 'INTERNAL_ERROR',
      message: 'Ichki xatolik',
    });
    expect(reportException).toHaveBeenCalledTimes(1);
    const [sent, ctx] = reportException.mock.calls[0];
    expect(sent).toBe(err);
    expect(ctx).toEqual({
      userId: 'b3c1a0d2-1111-4222-8333-444455556666',
      tags: { route: '/auth/otp', method: 'POST', status: 500, code: 'INTERNAL_ERROR' },
      extra: { requestId: 'req-7' },
    });
    expect(JSON.stringify(ctx)).not.toContain('998901234567');
  });

  it('HttpException 5xx (503, 502) ham yuboriladi', () => {
    for (const err of [
      new ServiceUnavailableException(),
      new HttpException('bad gw', HttpStatus.BAD_GATEWAY),
    ]) {
      const { h } = host();
      filter.catch(err, h);
    }
    expect(reportException).toHaveBeenCalledTimes(2);
    expect(reportException.mock.calls.map((c) => c[1].tags.status)).toEqual([503, 502]);
  });
});
