import { configDefaults, defineConfig } from 'vitest/config';

// Agent worktrees live under .claude/; their copies of the tests must not run twice.
export default defineConfig({ test: { exclude: [...configDefaults.exclude, '.claude/**', 'static/**', 'remote-agent/node_modules/**', 'whatsapp-worker/**'] } });
