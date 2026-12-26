import { afterEach, describe, expect, it, vi } from "vitest";
import { createAiProvider, lastAiCallOutcome } from "../src/ai/provider.js";
import type { AppConfig } from "../src/config.js";
import { answerFromMatchFactsDeterministic, type MatchFacts } from "../src/domain/ask.js";
import type { BallEvent } from "../src/domain/types.js";

function makeConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    nodeEnv: "test",
    port: 4000,
    corsOrigin: "http://localhost:5173",
    storageDriver: "memory",
    databaseUrl: null,
    redisUrl: null,
    jwtSecret: "test-secret",
    jwtExpiresIn: "1d",
    adminSeed: null,
    demoSimulatorEnabled: false,
    demoTickMs: 2500,
    aiProvider: "groq",
    aiTimeoutMs: 2000,
    geminiApiKey: null,
    geminiModel: "gemini-2.5-flash",
    groqApiKey: "gsk-test-key",
    groqModel: "qwen/qwen3.8-27b",
    openrouterApiKey: "sk-or-test-key",
    openrouterModel: "nvidia/nemotron-3.5-lightning:free",
    nvidiaApiKey: "nvapi-test-key",
    nvidiaModel: "nvidia/nemotron-3.5-lightning-30b-a3b",
    ...overrides
  };
}

function nvidiaOk(content: string): Response {
  return new Response(
    JSON.stringify({ choices: [{ message: { content } }] }),
    { status: 200, headers: { "content-type": "application/json" } }
  );
}

function readRequestBody(call: unknown[] | undefined): Record<string, unknown> {
  return JSON.parse(String((call?.[1] as RequestInit | undefined)?.body ?? "{}")) as Record<string, unknown>;
}

const sampleBall: BallEvent = {
  matchId: "demo",
  cycle: 1,
  seq: 1,
  innings: 1,
  over: 1,
  ballInOver: 1,
  overDisplay: "0.1",
  batter: "V. Kohli",
  nonStriker: "F. Du Plessis",
  bowler: "J. Bumrah",
  runsBatter: 4,
  runsExtras: 0,
  runsTotal: 4,
  extrasType: "none",
  isLegal: true,
  isWicket: false,
  dismissalType: null,
  commentary: "",
  scoreSnapshot: { runs: 4, wickets: 0, overs: "0.1" },
  createdAt: "2026-12-24T12:00:00.000Z"
};

const sampleFacts: MatchFacts = {
  matchId: "demo",
  title: "Bengaluru XI vs Mumbai XI",
  asOfSeq: 12,
  status: "completed",
  currentInnings: 2,
  target: 11,
  innings1: {
    innings: 1,
    team: "Bengaluru XI",
    runs: 10,
    wickets: 10,
    overs: "2.0",
    runRate: 5,
    topScorer: { name: "V. Kohli", runs: 10, balls: 3 },
    topBowler: { name: "K. Patel", wickets: 6, runs: 0, overs: "1.0" },
    extras: { total: 0, wides: 0, noBalls: 0, byes: 0, legByes: 0 },
    boundaries: { fours: 1, sixes: 1 },
    lastWicket: null
  } as MatchFacts["innings1"],
  innings2: null
};

describe("Ask innings selection", () => {
  it("uses the requested first innings after play has moved to the second", () => {
    const facts: MatchFacts = {
      ...sampleFacts,
      innings1: {
        ...sampleFacts.innings1,
        team: "India",
        batters: [],
        bowlers: [],
        scoreAfterOverByNumber: { 5: { runs: 35, wickets: 1 } }
      },
      innings2: {
        ...sampleFacts.innings1,
        team: "Australia",
        batters: [],
        bowlers: [],
        scoreAfterOverByNumber: {},
        requiredRunRate: 7,
        runsNeeded: 36,
        ballsRemaining: 90
      }
    };
    const answer = answerFromMatchFactsDeterministic(
      "What was the score after 5 overs in innings 1?",
      facts
    );
    expect(answer).toEqual({
      answer: "India were 35/1 after 5 overs in innings 1.",
      grounded: true
    });
  });
});

describe("AI provider: Groq primary with OpenRouter failover", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("uses Groq first for ball commentary without calling OpenRouter", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [{ message: { content: "2" } }]
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      )
    );

    const provider = createAiProvider(makeConfig());
    const result = await provider.generateBallCommentary(sampleBall);

    expect(result).toBe("FOUR! V. Kohli finds the boundary off J. Bumrah on 0.1.");
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(String(fetchSpy.mock.calls[0]?.[0])).toContain("api.groq.com");
  });

  it("fails over to OpenRouter when Groq returns HTTP 429 on innings summary", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response("rate limited", { status: 429 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content:
                    "Bengaluru XI posted 10/10 in 2.0 overs.\nV. Kohli scored all 10 runs off 3 balls.\nK. Patel dominated with 6 wickets for 0 runs."
                }
              }
            ]
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        )
      );

    const provider = createAiProvider(makeConfig());
    const result = await provider.generateInningsHighlights(sampleFacts, 1);

    expect(result.highlights).toEqual([
      "Bengaluru XI posted 10/10 in 2.0 overs.",
      "V. Kohli scored all 10 runs off 3 balls.",
      "K. Patel dominated with 6 wickets for 0 runs."
    ]);
    expect(result.source).toBe("llm");
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(String(fetchSpy.mock.calls[0]?.[0])).toContain("api.groq.com");
    expect(String(fetchSpy.mock.calls[1]?.[0])).toContain("openrouter.ai");
  });

  it("fails over to OpenRouter when Groq throws a network error", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValueOnce(new Error("Groq timeout"))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [{ message: { content: "OpenRouter backup: crunched through extra cover." } }]
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        )
      );

    const provider = createAiProvider(makeConfig());
    const result = await provider.generateBallCommentary(sampleBall);

    expect(result).toBe("V. Kohli drives J. Bumrah cleanly to the boundary for FOUR.");
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(String(fetchSpy.mock.calls[1]?.[0])).toContain("openrouter.ai");
  });

  it("falls back to OpenRouter when GROQ_API_KEY is missing", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [{ message: { content: "OpenRouter direct fallback commentary." } }]
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      )
    );

    const provider = createAiProvider(makeConfig({ groqApiKey: null }));
    const result = await provider.generateBallCommentary(sampleBall);

    expect(result).toBe("V. Kohli drives J. Bumrah cleanly to the boundary for FOUR.");
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(String(fetchSpy.mock.calls[0]?.[0])).toContain("openrouter.ai");
  });

  it("fails over to OpenRouter when Groq times out", async () => {
    const timeout = new DOMException("The operation timed out", "TimeoutError");
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValueOnce(timeout)
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [{ message: { content: "OpenRouter timeout fallback commentary." } }]
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        )
      );

    const result = await createAiProvider(makeConfig()).generateBallCommentary(sampleBall);

    expect(result).toBe("V. Kohli drives J. Bumrah cleanly to the boundary for FOUR.");
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(String(fetchSpy.mock.calls[1]?.[0])).toContain("openrouter.ai");
  });

  it("fails over to OpenRouter when Groq returns empty content", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ choices: [{ message: { content: "   " } }] }),
          { status: 200, headers: { "content-type": "application/json" } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ choices: [{ message: { content: "OpenRouter empty-content fallback." } }] }),
          { status: 200, headers: { "content-type": "application/json" } }
        )
      );

    const result = await createAiProvider(makeConfig()).generateBallCommentary(sampleBall);

    expect(result).toBe("V. Kohli drives J. Bumrah cleanly to the boundary for FOUR.");
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(String(fetchSpy.mock.calls[1]?.[0])).toContain("openrouter.ai");
  });

  it("does not report OpenRouter as attempted when no provider key exists", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    const result = await createAiProvider(
      makeConfig({ groqApiKey: null, openrouterApiKey: null, nvidiaApiKey: null })
    ).generateBallCommentary(sampleBall);

    expect(result).toContain("V. Kohli");
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(lastAiCallOutcome()).toEqual({ provider: null, usedFallback: true });
  });

  it("returns deterministic fallback summary when Groq, OpenRouter, and NVIDIA all fail", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response("groq 429", { status: 429 }))
      .mockResolvedValueOnce(new Response("openrouter 429", { status: 429 }))
      .mockResolvedValueOnce(new Response("nvidia 429", { status: 429 }));

    const provider = createAiProvider(makeConfig());
    const result = await provider.generateInningsHighlights(sampleFacts, 1);

    expect(result.highlights).toHaveLength(3);
    expect(result.highlights[0]).toContain("Bengaluru XI finished innings 1 at 10/10");
    expect(result.source).toBe("fallback");
    expect(fetchSpy).toHaveBeenCalledTimes(3);
    expect(String(fetchSpy.mock.calls[2]?.[0])).toContain("integrate.api.nvidia.com");
    expect(lastAiCallOutcome()).toEqual({ provider: "nvidia", usedFallback: true });
  });

  it("fails over to NVIDIA when Groq and OpenRouter both hit rate limits", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response("groq 429", { status: 429 }))
      .mockResolvedValueOnce(new Response("openrouter 429", { status: 429 }))
      .mockResolvedValueOnce(
        nvidiaOk(
          "Bengaluru XI posted 10/10 in 2.0 overs.\nV. Kohli scored all 10 runs off 3 balls.\nK. Patel took 6 wickets for 0 runs."
        )
      );

    const result = await createAiProvider(makeConfig()).generateInningsHighlights(sampleFacts, 1);

    expect(result.source).toBe("llm");
    expect(result.highlights[2]).toBe("K. Patel took 6 wickets for 0 runs.");
    expect(fetchSpy).toHaveBeenCalledTimes(3);
    expect(String(fetchSpy.mock.calls[2]?.[0])).toBe(
      "https://integrate.api.nvidia.com/v1/chat/completions"
    );
    const nvidiaInit = fetchSpy.mock.calls[2]?.[1] as RequestInit | undefined;
    expect((nvidiaInit?.headers as Record<string, string> | undefined)?.authorization).toBe(
      "Bearer nvapi-test-key"
    );
    const body = readRequestBody(fetchSpy.mock.calls[2]);
    expect(body.model).toBe("nvidia/nemotron-3.5-lightning-30b-a3b");
    expect(body.chat_template_kwargs).toEqual({ enable_thinking: false });
    expect(lastAiCallOutcome()).toEqual({ provider: "nvidia", usedFallback: false });
  });

  it("uses NVIDIA directly when AI_PROVIDER=nvidia", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(nvidiaOk("NVIDIA commentary: Kohli caresses it through cover."));

    const result = await createAiProvider(
      makeConfig({
        aiProvider: "nvidia",
        groqApiKey: null,
        openrouterApiKey: null
      })
    ).generateBallCommentary(sampleBall);

    expect(result).toBe("V. Kohli drives J. Bumrah cleanly to the boundary for FOUR.");
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(String(fetchSpy.mock.calls[0]?.[0])).toContain("integrate.api.nvidia.com");
    expect(lastAiCallOutcome()).toEqual({ provider: "nvidia", usedFallback: false });
  });

  it("fails over to NVIDIA when OpenRouter mode is rate limited", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response("openrouter 429", { status: 429 }))
      .mockResolvedValueOnce(nvidiaOk("NVIDIA backup commentary."));

    const result = await createAiProvider(
      makeConfig({ aiProvider: "openrouter", groqApiKey: null })
    ).generateBallCommentary(sampleBall);

    expect(result).toBe("V. Kohli drives J. Bumrah cleanly to the boundary for FOUR.");
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(String(fetchSpy.mock.calls[0]?.[0])).toContain("openrouter.ai");
    expect(String(fetchSpy.mock.calls[1]?.[0])).toContain("integrate.api.nvidia.com");
  });

  it("returns deterministic fallback when NVIDIA is the only provider and fails", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response("nvidia 500", { status: 500 }));

    const result = await createAiProvider(
      makeConfig({ aiProvider: "nvidia", groqApiKey: null, openrouterApiKey: null })
    ).generateBallCommentary(sampleBall);

    expect(result).toContain("V. Kohli drives J. Bumrah cleanly to the boundary for FOUR.");
    expect(lastAiCallOutcome()).toEqual({ provider: "nvidia", usedFallback: true });
  });

  it("splits a one-line, three-sentence summary into three AI highlights", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      nvidiaOk(
        "Bengaluru XI scored 10 runs in 2.0 overs. V. Kohli top-scored with 10 runs off 3 balls. K. Patel took 6 wickets for 0 runs."
      )
    );

    const result = await createAiProvider(
      makeConfig({ aiProvider: "nvidia", groqApiKey: null, openrouterApiKey: null })
    ).generateInningsHighlights(sampleFacts, 1);

    expect(result.highlights).toEqual([
      "Bengaluru XI scored 10 runs in 2.0 overs.",
      "V. Kohli top-scored with 10 runs off 3 balls.",
      "K. Patel took 6 wickets for 0 runs."
    ]);
    expect(result.source).toBe("llm");
  });

  it("labels a partly padded summary as fallback", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({ choices: [{ message: { content: "Bengaluru XI lost ten wickets.\nJ. Bumrah led the attack." } }] }),
        { status: 200, headers: { "content-type": "application/json" } }
      )
    );

    const result = await createAiProvider(makeConfig()).generateInningsHighlights(sampleFacts, 1);

    expect(result.highlights).toHaveLength(3);
    expect(result.highlights[0]).toBe("Bengaluru XI lost ten wickets.");
    expect(result.highlights[2]).toContain("K. Patel led the bowling");
    expect(result.source).toBe("fallback");
  });

  it("blocks chat when the model returns an invalid moderation verdict", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({ choices: [{ message: { content: "UNCERTAIN" } }] }),
        { status: 200, headers: { "content-type": "application/json" } }
      )
    );

    const result = await createAiProvider(makeConfig()).moderateChat("A close match today");
    expect(result.allowed).toBe(false);
  });

  it("continues to NVIDIA when the middle OpenRouter provider throws a network error", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response("groq 429", { status: 429 }))
      .mockRejectedValueOnce(new Error("OpenRouter network reset"))
      .mockResolvedValueOnce(nvidiaOk("NVIDIA rescued the commentary."));

    const result = await createAiProvider(makeConfig()).generateBallCommentary(sampleBall);

    expect(result).toBe("V. Kohli drives J. Bumrah cleanly to the boundary for FOUR.");
    expect(fetchSpy).toHaveBeenCalledTimes(3);
    expect(String(fetchSpy.mock.calls[2]?.[0])).toContain("integrate.api.nvidia.com");
  });

  it("continues to NVIDIA when OpenRouter mode throws a network error", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValueOnce(new Error("OpenRouter unreachable"))
      .mockResolvedValueOnce(
        nvidiaOk(
          "Bengaluru XI posted 10/10 in 2.0 overs.\nV. Kohli scored 10 runs off 3 balls.\nK. Patel took 6 wickets for 0 runs."
        )
      );

    const result = await createAiProvider(
      makeConfig({ aiProvider: "openrouter", groqApiKey: null })
    ).generateInningsHighlights(sampleFacts, 1);

    expect(result.source).toBe("llm");
    expect(result.highlights).toHaveLength(3);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(String(fetchSpy.mock.calls[1]?.[0])).toContain("integrate.api.nvidia.com");
  });

  it("replaces a summary highlight that cites a number absent from match facts", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content:
                  "Bengaluru XI posted 10/10 in 2.0 overs.\nV. Kohli scored 99 runs off 3 balls.\nK. Patel dominated with 6 wickets for 0 runs."
              }
            }
          ]
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      )
    );

    const result = await createAiProvider(makeConfig()).generateInningsHighlights(sampleFacts, 1);

    expect(result.highlights[0]).toContain("10/10");
    expect(result.highlights[1]).toBe("V. Kohli top-scored with 10 (3b).");
    expect(result.highlights.join(" ")).not.toContain("99");
    expect(result.source).toBe("fallback");
  });

  it("refuses an Ask LLM answer that cites a number absent from match facts", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [{ message: { content: "V. Kohli has scored 99 runs in this match." } }]
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      )
    );

    const result = await createAiProvider(makeConfig()).answerMatchQuestion(
      "Compare the two captains",
      sampleFacts
    );

    expect(result.grounded).toBe(false);
    expect(result.answer).not.toContain("99");
    expect(result.answer.toLowerCase()).toContain("not available");
  });

  it("returns a grounded Ask LLM answer when every number is present in match facts", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [{ message: { content: "V. Kohli has scored 10 runs off 3 balls." } }]
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      )
    );

    const result = await createAiProvider(makeConfig()).answerMatchQuestion(
      "Compare the two captains",
      sampleFacts
    );

    expect(result).toEqual({
      answer: "V. Kohli has scored 10 runs off 3 balls.",
      grounded: true
    });
  });

  it("rejects non-striker run-out commentary that names the striker and sends outBatter/nonStriker to LLM", async () => {
    const runOutBall: BallEvent = {
      ...sampleBall,
      seq: 95,
      over: 16,
      ballInOver: 5,
      overDisplay: "15.5",
      batter: "C. Green",
      nonStriker: "F. Du Plessis",
      bowler: "J. Bumrah",
      runsBatter: 0,
      runsExtras: 0,
      runsTotal: 0,
      isWicket: true,
      dismissalType: "run_out",
      outBatter: "F. Du Plessis",
      scoreSnapshot: { runs: 125, wickets: 4, overs: "15.5", runRate: 7.89 }
    };

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      nvidiaOk("C. Green run out 0, score 125/4.")
    );

    const provider = createAiProvider(makeConfig());
    const result = await provider.generateBallCommentary(runOutBall);

    // Prompt must include authoritative nonStriker & outBatter
    const reqBody = readRequestBody(fetchSpy.mock.calls[0]);
    const userMsg = (reqBody.messages as Array<{ role: string; content: string }>).find(
      (m) => m.role === "user"
    );
    expect(userMsg?.content).toContain("F. Du Plessis");
    expect(userMsg?.content).not.toContain("C. Green run out");

    // Rejected hallucination falls back to authoritative non-striker run-out text without bowler credit
    expect(result).toContain("F. Du Plessis");
    expect(result).toContain("run out");
    expect(result).not.toContain("C. Green");
    expect(result).not.toContain("J. Bumrah");
    expect(result).toContain("125/4");
  });

  it("rejects dot-ball commentary that hallucinates a caught wicket or wrong score", async () => {
    const dotBall: BallEvent = {
      ...sampleBall,
      seq: 114,
      over: 19,
      ballInOver: 6,
      overDisplay: "18.6",
      batter: "D. Karthik",
      nonStriker: "M. Lomror",
      bowler: "P. Chawla",
      runsBatter: 0,
      runsExtras: 0,
      runsTotal: 0,
      isWicket: false,
      dismissalType: "none",
      outBatter: null,
      scoreSnapshot: { runs: 145, wickets: 3, overs: "18.6", runRate: 7.63 }
    };

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      nvidiaOk("D. Karthik c P. Chawla b P. Chawla 0, score 145/4.")
    );

    const provider = createAiProvider(makeConfig());
    const result = await provider.generateBallCommentary(dotBall);

    expect(result).toBe("Dot ball from P. Chawla to D. Karthik on 18.6.");
    expect(result.toLowerCase()).not.toContain("caught");
    expect(result).not.toContain("145/4");
  });

  it("rejects caught commentary that labels the bowler as the catcher without fielder data", async () => {
    const caughtBall: BallEvent = {
      ...sampleBall,
      seq: 42,
      over: 7,
      ballInOver: 2,
      overDisplay: "6.2",
      batter: "D. Karthik",
      nonStriker: "M. Lomror",
      bowler: "P. Chawla",
      runsBatter: 0,
      runsExtras: 0,
      runsTotal: 0,
      isWicket: true,
      dismissalType: "caught",
      outBatter: "D. Karthik",
      scoreSnapshot: { runs: 54, wickets: 3, overs: "6.2", runRate: 8.53 }
    };

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      nvidiaOk("D. Karthik c P. Chawla b P. Chawla on 6.2, 54/3.")
    );

    const provider = createAiProvider(makeConfig());
    const result = await provider.generateBallCommentary(caughtBall);

    expect(result).toContain("D. Karthik");
    expect(result).toContain("is caught off P. Chawla");
    expect(result).not.toMatch(/c\s+P\.\s*Chawla/i);
  });

  it("uses the dismissed batter's recorded runs instead of inventing a duck", async () => {
    const wicket: BallEvent = {
      ...sampleBall,
      isWicket: true,
      dismissalType: "lbw",
      outBatter: "V. Kohli",
      runsBatter: 0
    };
    const line = await createAiProvider(
      makeConfig({ groqApiKey: null, openrouterApiKey: null, nvidiaApiKey: null })
    ).generateBallCommentary(wicket, 5);
    expect(line).toContain("V. Kohli is out (lbw) for 5");
    expect(line).not.toContain("for 0");
  });

  it("accepts accurate LLM commentary for a non-striker run out", async () => {
    const runOutBall: BallEvent = {
      ...sampleBall,
      seq: 95,
      over: 16,
      ballInOver: 5,
      overDisplay: "15.5",
      batter: "C. Green",
      nonStriker: "F. Du Plessis",
      bowler: "J. Bumrah",
      runsBatter: 0,
      runsExtras: 0,
      runsTotal: 0,
      isWicket: true,
      dismissalType: "run_out",
      outBatter: "F. Du Plessis",
      scoreSnapshot: { runs: 125, wickets: 4, overs: "15.5", runRate: 7.89 }
    };

    const accurate = "F. Du Plessis is run out at the non-striker's end on 15.5, 125/4.";
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(nvidiaOk(accurate));

    const provider = createAiProvider(makeConfig());
    const result = await provider.generateBallCommentary(runOutBall);
    expect(result).toContain("F. Du Plessis is run out");
  });
});
