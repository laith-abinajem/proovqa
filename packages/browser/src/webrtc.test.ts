// Needs Chromium and Firefox and a network address on this machine: WebRTC sends UDP, which no proxy carries.
import { createSocket } from 'node:dgram';
import { networkInterfaces } from 'node:os';
import { describe, expect, it } from 'vitest';
import { BrowserSession, type Engine } from './session.js';

/** An address of this machine on its network: private, so a page may not reach it. */
const ownAddress = Object.values(networkInterfaces())
  .flat()
  .find((a) => a && a.family === 'IPv4' && !a.internal)?.address;

describe('WebRTC from a page that may not reach private addresses', () => {
  for (const engine of ['chromium', 'firefox'] as Engine[]) {
    it.skipIf(!ownAddress)(`${engine}: sends no UDP to a private address, as nothing goes around the proxy`, async () => {
      const udp = createSocket('udp4');
      let packets = 0;
      udp.on('message', () => packets++);
      await new Promise<void>((r) => udp.bind(0, '0.0.0.0', r));
      const session = new BrowserSession(engine);
      await session.open();
      try {
        const ctx = await session.newContext();
        const page = await ctx.newPage();
        await page.evaluate(
          async ({ ip, port }) => {
            const pc = new RTCPeerConnection({ iceServers: [{ urls: `stun:${ip}:${port}` }] });
            pc.createDataChannel('probe');
            await pc.setLocalDescription(await pc.createOffer());
            await new Promise((r) => setTimeout(r, 3000));
            pc.close();
          },
          { ip: ownAddress!, port: udp.address().port },
        );
        expect(packets).toBe(0);
        await ctx.close();
      } finally {
        await session.close();
        udp.close();
      }
    }, 60_000);
  }
});
