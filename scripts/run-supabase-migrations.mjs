import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { validateTargetFromEnvironment } from "./supabase-target.mjs";

export const APPROVED_MIGRATION_FILES = Object.freeze([
  "20261013143000_stage3_core_schema.sql",
  "20261015220000_stage3_auth_and_rls.sql",
  "20261017120000_fix_recursive_listing_rls.sql",
  "20261017180000_stage3_storage.sql",
  "20261020160000_grant_property_image_id_insert.sql",
  "20261020200000_allow_orphan_image_delete_select.sql",
  "20261023120000_admin_moderation_security.sql",
  "20261025200000_fix_anonymous_published_image_metadata.sql",
  "20261027120000_stage5a_secure_enquiries.sql",
]);

export function selectApprovedMigrations(
  migrationsDirectory = path.resolve("supabase/migrations"),
  approvedFiles = APPROVED_MIGRATION_FILES,
) {
  const entries = readdirSync(migrationsDirectory)
    .filter((entry) => entry.endsWith(".sql"))
    .sort();
  const present = new Set(entries);
  const missing = approvedFiles.filter((file) => !present.has(file));
  if (missing.length > 0) {
    throw new Error(`Missing approved migration file(s): ${missing.join(", ")}`);
  }
  const approvedSet = new Set(approvedFiles);
  return {
    approved: [...approvedFiles],
    excluded: entries.filter((entry) => !approvedSet.has(entry)),
  };
}

export function createAllowlistedMigrationWorkspace(
  sourceRoot = process.cwd(),
  approvedFiles = APPROVED_MIGRATION_FILES,
) {
  const migrationsDirectory = path.join(sourceRoot, "supabase", "migrations");
  const { approved, excluded } = selectApprovedMigrations(migrationsDirectory, approvedFiles);
  const workdir = mkdtempSync(path.join(tmpdir(), "sat12-migrations-"));
  const targetSupabaseDir = path.join(workdir, "supabase");
  const targetMigrationsDir = path.join(targetSupabaseDir, "migrations");

  try {
    mkdirSync(targetMigrationsDir, { recursive: true });
    copyFileSync(
      path.join(sourceRoot, "supabase", "config.toml"),
      path.join(targetSupabaseDir, "config.toml"),
    );
    for (const file of approved) {
      copyFileSync(
        path.join(migrationsDirectory, file),
        path.join(targetMigrationsDir, file),
      );
    }
  } catch (error) {
    rmSync(workdir, { recursive: true, force: true });
    throw error;
  }

  return {
    workdir,
    approved,
    excluded,
    cleanup: () => rmSync(workdir, { recursive: true, force: true }),
  };
}

const require = createRequire(import.meta.url);
const SUPABASE_BINARY_PACKAGES = {
  darwin: { arm64: ["darwin-arm64"], x64: ["darwin-x64"] },
  linux: {
    arm64: ["linux-arm64", "linux-arm64-musl"],
    x64: ["linux-x64", "linux-x64-musl"],
  },
  win32: { arm64: ["windows-arm64"], x64: ["windows-x64"] },
};

export function resolveSupabaseExecutable(
  platform = process.platform,
  architecture = process.arch,
) {
  const override = process.env.SUPABASE_CLI_BINARY_OVERRIDE;
  if (override) return override;

  const candidates = SUPABASE_BINARY_PACKAGES[platform]?.[architecture] ?? [];
  const extension = platform === "win32" ? ".exe" : "";
  for (const candidate of candidates) {
    try {
      const packageDirectory = path.dirname(
        require.resolve(`@supabase/cli-${candidate}/package.json`),
      );
      return path.join(packageDirectory, "bin", `supabase${extension}`);
    } catch {}
  }
  throw new Error(`No Supabase CLI binary is installed for ${platform}-${architecture}.`);
}

export function buildMigrationCommands(projectRef, apply) {
  const commands = [
    ["supabase", "link", "--project-ref", projectRef],
    ["supabase", "migration", "list", "--linked"],
    ["supabase", "db", "push", "--linked", "--dry-run"],
  ];
  if (apply) commands.push(["supabase", "db", "push", "--linked"]);
  return commands;
}

export function buildSupabaseInvocation(
  command,
  executable = resolveSupabaseExecutable(),
) {
  return {
    executable,
    args: command.slice(1),
  };
}

export function runMigrationWorkflow(apply, env = process.env, options = {}) {
  const { projectRef } = validateTargetFromEnvironment(apply ? "migrate" : "read", env);
  const workspace = createAllowlistedMigrationWorkspace(
    options.sourceRoot ?? process.cwd(),
    options.approvedFiles ?? APPROVED_MIGRATION_FILES,
  );
  const write = options.write ?? ((message) => process.stdout.write(message));
  const spawn = options.spawn ?? spawnSync;
  const executable = options.executable ?? resolveSupabaseExecutable();

  try {
    write(`Allowlisted migrations (${workspace.approved.length}): ${workspace.approved.join(", ")}\n`);
    if (workspace.excluded.length > 0) {
      write(`Excluding unapproved migrations: ${workspace.excluded.join(", ")}\n`);
    }
    for (const command of buildMigrationCommands(projectRef, apply)) {
      const invocation = buildSupabaseInvocation(command, executable);
      const result = spawn(invocation.executable, invocation.args, {
        cwd: workspace.workdir,
        env,
        stdio: "inherit",
        shell: false,
      });
      if (result.error) throw result.error;
      if (result.status !== 0) {
        throw new Error(`Supabase command failed with exit code ${result.status}.`);
      }
    }
  } finally {
    workspace.cleanup();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const mode = process.argv[2] ?? "preview";
  if (!['preview', 'apply'].includes(mode)) {
    process.stderr.write("Usage: run-supabase-migrations.mjs [preview|apply]\n");
    process.exitCode = 1;
  } else {
    try {
      runMigrationWorkflow(mode === "apply");
    } catch (error) {
      process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
      process.exitCode = 1;
    }
  }
}
