import { ApiRequestError } from '@zornavo/panel-ui';

export function errorCode(e: unknown): string | null {
  return e instanceof ApiRequestError ? e.code : null;
}
