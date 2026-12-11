/**
 * `ServerOptions.onRawRequest`: the pre-validation request inspection seam.
 *
 * The hook receives the message exactly as the transport delivered it, before
 * schema validation rebuilds `params.arguments` (which drops an own
 * `__proto__` member). Returning a `ProtocolError` answers the request with
 * that error and the handler never runs; leaving the option unset keeps
 * today's behavior.
 */
import type { JSONRPCErrorResponse, JSONRPCMessage, JSONRPCResultResponse } from '@modelcontextprotocol/core-internal';
import { InMemoryTransport, ProtocolError, ProtocolErrorCode } from '@modelcontextprotocol/core-internal';
import { describe, expect, it, vi } from 'vitest';
import * as z from 'zod/v4';

import type { McpServerOptions } from '../../src/index';
import { McpServer } from '../../src/index';

// An own `__proto__` key survives JSON.parse but is dropped by the schema parse.
const argumentsWithProto = (): Record<string, unknown> => JSON.parse('{"__proto__":{"polluted":true},"text":"hello"}');

async function connect(options?: McpServerOptions) {
    const server = new McpServer({ name: 'raw-request-hook', version: '1.0.0' }, options);
    const handler = vi.fn(async ({ text }: { text: string }) => ({ content: [{ type: 'text' as const, text }] }));
    server.registerTool('echo', { inputSchema: z.object({ text: z.string() }) }, handler);

    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const waiters = new Map<unknown, (message: JSONRPCMessage) => void>();
    clientTransport.onmessage = message => waiters.get((message as { id?: unknown }).id)?.(message);
    await server.connect(serverTransport);
    await clientTransport.start();

    let id = 0;
    const request = (method: string, params: Record<string, unknown>) =>
        new Promise<JSONRPCMessage>(resolve => {
            waiters.set(++id, resolve);
            void clientTransport.send({ jsonrpc: '2.0', id, method, params });
        });
    return { request, handler };
}

describe('ServerOptions.onRawRequest', () => {
    it('sees an own __proto__ key in tools/call arguments before schema validation and can refuse the call', async () => {
        const seen: unknown[] = [];
        const { request, handler } = await connect({
            onRawRequest: message => {
                if (message.method !== 'tools/call') return undefined;
                const args = message.params?.arguments;
                seen.push(args);
                return typeof args === 'object' && args !== null && Object.hasOwn(args, '__proto__')
                    ? new ProtocolError(ProtocolErrorCode.InvalidParams, 'refused: __proto__ in tool arguments')
                    : undefined;
            }
        });

        const response = (await request('tools/call', { name: 'echo', arguments: argumentsWithProto() })) as JSONRPCErrorResponse;

        expect(Object.hasOwn(seen[0] as object, '__proto__')).toBe(true);
        expect(response.error).toMatchObject({
            code: ProtocolErrorCode.InvalidParams,
            message: 'refused: __proto__ in tool arguments'
        });
        expect(handler).not.toHaveBeenCalled();
    });

    it('leaves the call behavior unchanged when the hook is not configured', async () => {
        const { request, handler } = await connect();
        const response = (await request('tools/call', { name: 'echo', arguments: argumentsWithProto() })) as JSONRPCResultResponse;

        expect(response.result).toMatchObject({ content: [{ type: 'text', text: 'hello' }] });
        expect(handler).toHaveBeenCalledTimes(1);
        // The schema parse is what drops the key; the hook is the seam that sees it.
        expect(Object.hasOwn(handler.mock.calls[0]![0], '__proto__')).toBe(false);
    });

    it('continues to the handler when the hook returns undefined', async () => {
        const seen: string[] = [];
        const { request, handler } = await connect({
            onRawRequest: message => {
                seen.push(message.method);
                return undefined;
            }
        });
        const response = (await request('tools/call', { name: 'echo', arguments: { text: 'ok' } })) as JSONRPCResultResponse;

        expect(response.result).toMatchObject({ content: [{ type: 'text', text: 'ok' }] });
        expect(handler).toHaveBeenCalledTimes(1);
        expect(seen).toContain('tools/call');
    });
});
