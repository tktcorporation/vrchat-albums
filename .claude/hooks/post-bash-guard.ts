#!/usr/bin/env bun
// Bash の後に .claude/hooks/project/post-bash/ のフックを走らせ、additionalContext をまとめる。
import { runProjectPostHooks } from './project-post-hooks.ts';

await runProjectPostHooks('post-bash');
