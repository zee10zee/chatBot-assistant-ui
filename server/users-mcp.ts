import { randomUUID } from "node:crypto";
import { readFile, rename, unlink, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { z } from "zod";

const usersFile = fileURLToPath(new URL("../data/users.json", import.meta.url));

const userSchema = z.object({
  name: z.string().trim().min(1).max(100),
  email: z.email().trim().toLowerCase(),
  phone: z.string().trim().min(1).max(30).optional(),
});

type User = z.infer<typeof userSchema>;

let pendingWrite = Promise.resolve();

function withWriteLock<T>(operation: () => Promise<T>): Promise<T> {
  const result = pendingWrite.then(operation);
  pendingWrite = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}

async function readUsers(): Promise<User[]> {
  const contents = await readFile(usersFile, "utf8");
  const parsed = z.array(userSchema).safeParse(JSON.parse(contents));

  if (!parsed.success) {
    throw new Error(`The users data file is invalid: ${parsed.error.message}`);
  }

  return parsed.data;
}

async function writeUsers(users: User[]): Promise<void> {
  const temporaryFile = `${usersFile}.${process.pid}.${randomUUID()}.tmp`;
  await writeFile(temporaryFile, `${JSON.stringify(users, null, 2)}\n`, {
    encoding: "utf8",
    flag: "wx",
  });

  try {
    await rename(temporaryFile, usersFile);
  } catch (error) {
    try {
      await unlink(temporaryFile);
    } catch (cleanupError) {
      console.error("Could not remove the temporary users file:", cleanupError);
    }

    throw error;
  }
}

async function addUser(input: User): Promise<User> {
  return withWriteLock(async () => {
    const users = await readUsers();
    const email = input.email.toLowerCase();

    if (users.some((user) => user.email.toLowerCase() === email)) {
      throw new Error(`A user with email ${email} already exists.`);
    }

    const user = { ...input, email };
    users.push(user);
    await writeUsers(users);
    return user;
  });
}

const server = new McpServer({
  name: "local-users",
  version: "1.0.0",
});

server.registerTool(
  "add_user",
  {
    title: "Add user",
    description:
      "Add a user to the local users JSON file. Email addresses must be unique.",
    inputSchema: userSchema,
  },
  async (input) => {
    const user = await addUser(input);
    return {
      content: [
        {
          type: "text",
          text: `Added user ${user.name} (${user.email}).`,
        },
      ],
    };
  },
);

serveStdio(() => server, {
  onerror: (error) => console.error("Users MCP server error:", error),
});
