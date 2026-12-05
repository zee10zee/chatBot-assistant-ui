import { openrouter } from "@openrouter/ai-sdk-provider";
import {
  AISDKToolkit,
  type FrontendTools,
} from "@assistant-ui/ai-sdk";
import { defineMcpToolkit } from "@assistant-ui/react";
import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  stepCountIs,
  streamText,
  toUIMessageStream,
} from "ai";
import type { UIMessage } from "ai";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { fileURLToPath } from "node:url";

const modelId = "nvidia/nemotron-3-ultra-550b-a55b:free";
const projectRoot = fileURLToPath(new URL("../", import.meta.url));
const mcpToolkit = defineMcpToolkit({
  users: {
    type: "stdio",
    command: process.execPath,
    args: [
      "--import",
      "tsx",
      fileURLToPath(new URL("./users-mcp.ts", import.meta.url)),
    ],
    cwd: projectRoot,
    connectionTimeout: 10_000,
  },
});
const aiToolkit = new AISDKToolkit({ toolkit: mcpToolkit });

type ChatRequest = {
  messages: UIMessage[];
  system?: string;
  tools?: FrontendTools;
};

function isChatRequest(value: unknown): value is ChatRequest {
  return (
    typeof value === "object" &&
    value !== null &&
    "messages" in value &&
    Array.isArray(value.messages)
  );
}

function sendJson(
  response: ServerResponse,
  statusCode: number,
  body: { error: string },
) {
  response.writeHead(statusCode, { "content-type": "application/json" });
  response.end(JSON.stringify(body));
}

async function readBody(request: IncomingMessage) {
  const chunks: Buffer[] = [];

  for await (const chunk of request) {
    chunks.push(Buffer.from(chunk));
  }

  return Buffer.concat(chunks).toString("utf8");
}

const httpServer = createServer(async (request, response) => {
  if (request.method === "GET" && request.url === "/health") {
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({ status: "ok" }));
    return;
  }

  if (request.method !== "POST" || request.url !== "/api/chat") {
    sendJson(response, 404, { error: "Not found." });
    return;
  }

  if (!process.env.OPENROUTER_API_KEY) {
    sendJson(response, 503, {
      error: "Add OPENROUTER_API_KEY to .env.local before starting the chat server.",
    });
    return;
  }

  let body: unknown;
  try {
    body = JSON.parse(await readBody(request));
  } catch (error) {
    console.error("Could not parse chat request JSON:", error);
    sendJson(response, 400, { error: "The chat request must contain valid JSON." });
    return;
  }

  if (!isChatRequest(body)) {
    sendJson(response, 400, { error: "The chat request must include messages." });
    return;
  }

  const abortController = new AbortController();
  response.on("close", () => {
    if (!response.writableEnded) {
      abortController.abort();
    }
  });

  try {
    const tools = await aiToolkit.tools({ frontend: body.tools ?? {} });
    const result = streamText({
      abortSignal: abortController.signal,
      model: openrouter(modelId),
      instructions: body.system,
      messages: await convertToModelMessages(body.messages, { tools }),
      tools,
      stopWhen: stepCountIs(5),
    });
    const streamResponse = createUIMessageStreamResponse({
      stream: toUIMessageStream({ stream: result.stream }),
    });

    response.writeHead(
      streamResponse.status,
      Object.fromEntries(streamResponse.headers),
    );

    if (!streamResponse.body) {
      response.end();
      return;
    }

    Readable.fromWeb(streamResponse.body)
      .on("error", (error: Error) => {
        console.error("Chat response stream failed:", error);
        if (!response.headersSent) {
          sendJson(response, 500, { error: "The chat response stream failed." });
        } else {
          response.destroy(error);
        }
      })
      .pipe(response);
  } catch (error) {
    console.error("Chat request failed:", error);
    if (!response.headersSent) {
      sendJson(response, 500, { error: "The chat request could not be completed." });
    } else {
      response.destroy(error instanceof Error ? error : undefined);
    }
  }
});

httpServer.listen(3002, "127.0.0.1", () => {
  console.log("Assistant API listening on http://127.0.0.1:3002");
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    httpServer.close(() => {
      void aiToolkit.close().catch((error: unknown) => {
        console.error("Could not close the MCP toolkit:", error);
        process.exitCode = 1;
      });
    });
  });
}
