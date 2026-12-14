import { beforeEach, describe, expect, it, vi } from "vitest";

const upstash = vi.hoisted(() => ({
  eval: vi.fn(async (
    script: string,
    keys: string[],
    args: Array<string | number>,
  ) => {
    void [script, keys, args];
    return [1, 1, 1];
  }),
  constructor: vi.fn((configuration: unknown) => {
    void configuration;
  }),
}));

vi.mock("@upstash/redis", () => ({
  Redis: class Redis {
    constructor(configuration: unknown) {
      upstash.constructor(configuration);
    }

    eval(script: string, keys: string[], args: Array<string | number>) {
      return upstash.eval(script, keys, args);
    }
  },
}));

import {
  ENQUIRY_RATE_LIMIT_POLICY,
  enforceEnquiryAbuseProtection,
  type EnquiryAbuseDependencies,
} from "../abuse-protection";
import {
  createEnquiryAbuseDependencies,
  createStructuredEnquiryAbuseMetrics,
  unconfiguredDependencies,
} from "./dependencies";

const completeEnvironment = {
  SAT12_ENQUIRY_ABUSE_PROVIDER: "vercel-upstash",
  SAT12_RATE_LIMIT_HMAC_KEY: Buffer.alloc(32, 9).toString("base64"),
  SAT12_RATE_LIMIT_HMAC_KEY_VERSION: "v1",
  UPSTASH_REDIS_REST_URL: "https://example.upstash.io",
  UPSTASH_REDIS_REST_TOKEN: "placeholder-token-without-real-credentials",
  VERCEL: "1",
  VERCEL_ENV: "production",
} as const;

function mockDependencies(): EnquiryAbuseDependencies {
  return {
    resolver: { resolve: vi.fn(async () => ({ status: "trusted" as const, ip: "198.51.100.1" })) },
    keyDeriver: { derive: vi.fn(async () => ({ status: "derived" as const, key: "mock-key" })) },
    limiter: { consume: vi.fn(async () => ({ status: "allowed" as const })) },
    metrics: { record: vi.fn(async () => undefined) },
  };
}

describe("enquiry abuse dependency factory", () => {
  beforeEach(() => vi.clearAllMocks());

  it.each([
    ["missing provider", { ...completeEnvironment, SAT12_ENQUIRY_ABUSE_PROVIDER: undefined }],
    ["wrong provider", { ...completeEnvironment, SAT12_ENQUIRY_ABUSE_PROVIDER: "other" }],
    ["preview runtime", { ...completeEnvironment, VERCEL_ENV: "preview" }],
    ["missing Redis URL", { ...completeEnvironment, UPSTASH_REDIS_REST_URL: undefined }],
    ["non-HTTPS Redis URL", { ...completeEnvironment, UPSTASH_REDIS_REST_URL: "http://example.upstash.io" }],
    ["unexpected Redis host", { ...completeEnvironment, UPSTASH_REDIS_REST_URL: "https://example.com" }],
    ["missing Redis token", { ...completeEnvironment, UPSTASH_REDIS_REST_TOKEN: undefined }],
    ["missing HMAC key", { ...completeEnvironment, SAT12_RATE_LIMIT_HMAC_KEY: undefined }],
    ["invalid HMAC version", { ...completeEnvironment, SAT12_RATE_LIMIT_HMAC_KEY_VERSION: "INVALID VERSION" }],
  ])("keeps providers fail closed for %s", async (_name, environment) => {
    const dependencies = createEnquiryAbuseDependencies(environment);

    await expect(dependencies.resolver.resolve(new Headers({
      "x-vercel-forwarded-for": "8.8.8.8",
    }))).resolves.toMatchObject({ status: "unavailable" });
    await expect(dependencies.keyDeriver.derive("8.8.8.8")).resolves.toMatchObject({
      status: "unavailable",
    });
    expect(upstash.constructor).not.toHaveBeenCalled();
  });

  it("constructs configured adapters without exposing secret values", async () => {
    const dependencies = createEnquiryAbuseDependencies(completeEnvironment);

    await expect(dependencies.resolver.resolve(new Headers({
      "x-vercel-forwarded-for": "8.8.8.8",
    }))).resolves.toEqual({ status: "trusted", ip: "8.8.8.8" });
    await expect(dependencies.keyDeriver.derive("8.8.8.8")).resolves.toMatchObject({
      status: "derived",
      key: expect.not.stringContaining("8.8.8.8"),
    });
    await expect(dependencies.limiter.consume({
      mode: "atomic-all-windows",
      subjectKey: "opaque",
      policy: ENQUIRY_RATE_LIMIT_POLICY,
    })).resolves.toEqual({ status: "allowed" });
    expect(upstash.constructor).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(dependencies)).not.toContain(completeEnvironment.UPSTASH_REDIS_REST_TOKEN);
    expect(JSON.stringify(dependencies)).not.toContain(completeEnvironment.SAT12_RATE_LIMIT_HMAC_KEY);
  });

  it("exports unconfiguredDependencies as fail-closed default", () => {
    expect(unconfiguredDependencies.resolver).toBeDefined();
    expect(unconfiguredDependencies.keyDeriver).toBeDefined();
    expect(unconfiguredDependencies.limiter).toBeDefined();
    expect(unconfiguredDependencies.metrics).toBeDefined();
  });

  it("accepts injected dependencies in test/non-production environments", () => {
    const injected = mockDependencies();
    const dependencies = createEnquiryAbuseDependencies(
      { NODE_ENV: "test", VERCEL_ENV: undefined },
      { injected },
    );
    expect(dependencies).toBe(injected);
  });

  it("strictly forbids injected dependencies when VERCEL_ENV is production", () => {
    const injected = mockDependencies();
    expect(() =>
      createEnquiryAbuseDependencies(
        { ...completeEnvironment, VERCEL_ENV: "production" },
        { injected },
      ),
    ).toThrow("SAT12_ENQUIRY_INJECTED_DEPENDENCIES_FORBIDDEN_IN_PRODUCTION");
  });

  it("strictly forbids injected dependencies when NODE_ENV is production", () => {
    const injected = mockDependencies();
    expect(() =>
      createEnquiryAbuseDependencies(
        { NODE_ENV: "production" },
        { injected },
      ),
    ).toThrow("SAT12_ENQUIRY_INJECTED_DEPENDENCIES_FORBIDDEN_IN_PRODUCTION");
  });

  it("emits structured sat12.enquiry_abuse logs for allowed, limited, unavailable, and invalid_identity without PII or secrets", async () => {
    const logged: string[] = [];
    const infoSpy = vi.spyOn(console, "info").mockImplementation((line: unknown) => {
      logged.push(String(line));
    });

    try {
      const dependencies = createEnquiryAbuseDependencies(completeEnvironment);
      const validHeaders = new Headers({
        "x-vercel-forwarded-for": "8.8.8.8",
        "x-buyer-email": "buyer@example.com",
      });

      // 1. allowed
      await expect(enforceEnquiryAbuseProtection(validHeaders, dependencies)).resolves.toEqual({
        allowed: true,
      });

      // 2. limited
      upstash.eval.mockResolvedValueOnce([0, 5, 5]);
      await expect(enforceEnquiryAbuseProtection(validHeaders, dependencies)).resolves.toEqual({
        allowed: false,
        code: "RATE_LIMITED",
      });

      // 3. unavailable (Upstash failure)
      upstash.eval.mockRejectedValueOnce(new Error("Redis timeout"));
      await expect(enforceEnquiryAbuseProtection(validHeaders, dependencies)).resolves.toEqual({
        allowed: false,
        code: "BACKEND_UNAVAILABLE",
      });

      // 4. invalid_identity (missing trusted IP header)
      await expect(
        enforceEnquiryAbuseProtection(new Headers(), dependencies),
      ).resolves.toEqual({
        allowed: false,
        code: "BACKEND_UNAVAILABLE",
      });

      expect(logged).toHaveLength(4);
      const parsed = logged.map((line) => JSON.parse(line));
      expect(parsed).toEqual([
        {
          event: "sat12.enquiry_abuse",
          version: 1,
          route: "public-property-enquiry",
          policyVersion: "stage5c-v1",
          outcome: "allowed",
          reason: "allowed",
        },
        {
          event: "sat12.enquiry_abuse",
          version: 1,
          route: "public-property-enquiry",
          policyVersion: "stage5c-v1",
          outcome: "limited",
          reason: "limit_exhausted",
        },
        {
          event: "sat12.enquiry_abuse",
          version: 1,
          route: "public-property-enquiry",
          policyVersion: "stage5c-v1",
          outcome: "unavailable",
          reason: "limiter_unavailable",
        },
        {
          event: "sat12.enquiry_abuse",
          version: 1,
          route: "public-property-enquiry",
          policyVersion: "stage5c-v1",
          outcome: "invalid_identity",
          reason: "identity_invalid",
        },
      ]);

      const joined = logged.join("\n");
      expect(joined).not.toContain("8.8.8.8");
      expect(joined).not.toContain("buyer@example.com");
      expect(joined).not.toContain(completeEnvironment.SAT12_RATE_LIMIT_HMAC_KEY);
      expect(joined).not.toContain(completeEnvironment.UPSTASH_REDIS_REST_TOKEN);
      expect(joined).not.toContain("x-vercel-forwarded-for");
    } finally {
      infoSpy.mockRestore();
    }
  });

  it("strips unexpected fields and never breaks enquiry handling if logging throws", async () => {
    const metrics = createStructuredEnquiryAbuseMetrics(() => {
      throw new Error("log sink down");
    });

    const dependencies: EnquiryAbuseDependencies = {
      ...mockDependencies(),
      metrics,
    };

    await expect(
      enforceEnquiryAbuseProtection(new Headers(), dependencies),
    ).resolves.toEqual({ allowed: true });

    const captured: string[] = [];
    const safeMetrics = createStructuredEnquiryAbuseMetrics((line) => captured.push(line));
    safeMetrics.record({
      event: "sat12.enquiry_abuse",
      version: 1,
      route: "public-property-enquiry",
      policyVersion: "stage5c-v1",
      outcome: "allowed",
      reason: "allowed",
      rawIp: "198.51.100.99",
      secret: "top-secret",
    } as never);

    expect(captured).toHaveLength(1);
    expect(captured[0]).not.toContain("198.51.100.99");
    expect(captured[0]).not.toContain("top-secret");
  });
});
