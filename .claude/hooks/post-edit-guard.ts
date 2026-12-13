#!/usr/bin/env bun
// ファイルの編集（Write / Edit 等）の後に .claude/hooks/project/post-edit/ のフックを走らせ、additionalContext をまとめる。
import { runProjectPostHooks } from './project-post-hooks.ts';

await runProjectPostHooks('post-edit');
