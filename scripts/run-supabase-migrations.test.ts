import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

import {
  APPROVED_MIGRATION_FILES,
  buildMigrationCommands,
  buildSupabaseInvocation,
  createAllowlistedMigrationWorkspace,
  runMigrationWorkflow,
  selectApprovedMigrations,
} from "./run-supabase-migrations.mjs";

describe("buildMigrationCommands", () => {
  it("always links and previews before an approved apply", () => {
    expect(buildMigrationCommands("abcdefghijklmnopqrst", true)).toEqual([
      ["supabase", "link", "--project-ref", "abcdefghijklmnopqrst"],
      ["supabase", "migration", "list", "--linked"],
      ["supabase", "db", "push", "--linked", "--dry-run"],
      ["supabase", "db", "push", "--linked"],
    ]);
  });

  it("omits the mutating push in preview mode", () => {
    expect(buildMigrationCommands("abcdefghijklmnopqrst", false)).toHaveLength(3);
  });

  it("launches the installed native CLI instead of a Windows cmd shim", () => {
    const invocation = buildSupabaseInvocation(
      ["supabase", "migration", "list", "--linked"],
      "C:\\workspace\\node_modules\\@supabase\\cli-windows-x64\\bin\\supabase.exe",
    );

    expect(invocation).toEqual({
      executable:
        "C:\\workspace\\node_modules\\@supabase\\cli-windows-x64\\bin\\supabase.exe",
      args: ["migration", "list", "--linked"],
    });
  });
});

describe("migration allowlist isolation", () => {
  it("explicitly allowlists only migrations 1-9 and excludes unfinished Stage 5G", () => {
    expect(APPROVED_MIGRATION_FILES).toHaveLength(9);
    expect(APPROVED_MIGRATION_FILES).not.toContain(
      "20261031120000_stage5g_projects_locations.sql",
    );

    const { approved, excluded } = selectApprovedMigrations();
    expect(approved).toEqual(APPROVED_MIGRATION_FILES);
    expect(excluded).toContain("20261031120000_stage5g_projects_locations.sql");
  });

  it("stages an isolated temporary workspace containing only allowlisted migrations without altering repo files", () => {
    const workspace = createAllowlistedMigrationWorkspace();
    try {
      const stagedMigrations = readdirSync(
        path.join(workspace.workdir, "supabase", "migrations"),
      ).sort();
      expect(stagedMigrations).toEqual([...APPROVED_MIGRATION_FILES]);
      expect(stagedMigrations).not.toContain(
        "20261031120000_stage5g_projects_locations.sql",
      );
      expect(
        existsSync(path.join(workspace.workdir, "supabase", "config.toml")),
      ).toBe(true);
    } finally {
      workspace.cleanup();
    }

    expect(existsSync(workspace.workdir)).toBe(false);
    expect(
      existsSync(
        path.resolve("supabase/migrations/20261031120000_stage5g_projects_locations.sql"),
      ),
    ).toBe(true);
  });

  it("runs migration commands inside the isolated allowlisted workspace and logs excluded migrations", () => {
    const logs: string[] = [];
    const invocations: Array<{ args: string[]; cwd: string; staged: string[] }> = [];
    const spawn = vi.fn((_executable: string, args: string[], opts: { cwd: string }) => {
      const staged = readdirSync(path.join(opts.cwd, "supabase", "migrations")).sort();
      invocations.push({ args, cwd: opts.cwd, staged });
      return { status: 0 };
    });

    runMigrationWorkflow(
      false,
      {
        NODE_ENV: "test",
        SUPABASE_PROJECT_REF: "abcdefghijklmnopqrst",
        SAT12_APPROVED_PROJECT_REF: "abcdefghijklmnopqrst",
        NEXT_PUBLIC_SUPABASE_URL: "https://abcdefghijklmnopqrst.supabase.co",
        SAT12_DEVELOPMENT_DATA_CONFIRMED: "true",
      },
      {
        executable: "supabase-test-bin",
        spawn,
        write: (message: string) => logs.push(message),
      },
    );

    expect(invocations).toHaveLength(3);
    for (const call of invocations) {
      expect(call.staged).toEqual([...APPROVED_MIGRATION_FILES]);
    }
    expect(logs.join("")).toContain(
      "Excluding unapproved migrations: 20261031120000_stage5g_projects_locations.sql",
    );
    expect(existsSync(invocations[0].cwd)).toBe(false);
  });
});
