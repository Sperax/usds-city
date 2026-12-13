import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { defineConfig } from 'vite';

const world = process.env.WORLD_SERVER || 'http://127.0.0.1:8402';

/**
 * Publish the agent-discovery files with the site: /llms.txt, /.well-known/llms.txt,
 * /AGENTS.md, and /llms-full.txt (llms.txt + README + AGENTS.md + the skill in one file).
 */
function agentDiscovery() {
  return {
    name: 'agent-discovery',
    apply: 'build',
    closeBundle() {
      const out = 'dist';
      mkdirSync(`${out}/.well-known`, { recursive: true });
      copyFileSync('llms.txt', `${out}/llms.txt`);
      copyFileSync('llms.txt', `${out}/.well-known/llms.txt`);
      copyFileSync('AGENTS.md', `${out}/AGENTS.md`);
      const parts = ['llms.txt', 'README.md', 'AGENTS.md', 'skills/usds-city/SKILL.md'];
      writeFileSync(
        `${out}/llms-full.txt`,
        parts.map((f) => `<!-- ${f} -->\n\n${readFileSync(f, 'utf8').trim()}\n`).join('\n\n'),
      );
    },
  };
}

export default defineConfig({
  plugins: [agentDiscovery()],
  server: {
    proxy: {
      '/ws': { target: world.replace(/^http/, 'ws'), ws: true },
      '/api': world,
    },
  },
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
});
