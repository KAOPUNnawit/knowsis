import { PRESETS, type Roles } from './catalog.ts';
import type { Gateway, GenerateRequest } from './gateway.ts';

/** A recorded reply, or a function that builds one from the request (for calls made once per Claim). */
export type Reply = unknown;
export type Replies = Record<string, Reply[] | ((request: GenerateRequest<unknown>) => Reply)>;

export type RecordedGateway = Gateway & { calls: GenerateRequest<unknown>[] };

/**
 * The one test seam: pipelines run against recorded model replies, deterministic and free.
 * Each reply must still pass the request's schema, so a recording that drifts from the schema fails loudly.
 */
export function recordedGateway(replies: Replies, roles: Roles = PRESETS[0]!.roles): RecordedGateway {
  const queues = new Map(Object.entries(replies).map(([task, reply]) => [task, Array.isArray(reply) ? [...reply] : reply]));
  const calls: GenerateRequest<unknown>[] = [];
  return {
    calls,
    async generate(request) {
      calls.push(request as GenerateRequest<unknown>);
      const source = queues.get(request.task);
      let raw: Reply;
      if (typeof source === 'function') raw = source(request as GenerateRequest<unknown>);
      else if (source && source.length > 0) raw = source.shift();
      else throw new Error(`No recorded reply left for task "${request.task}"`);
      return { data: request.schema.parse(raw), model: roles[request.role], usage: { input: 0, output: 0 } };
    },
  };
}
