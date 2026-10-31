const assert = require("node:assert/strict");
const http = require("node:http");
const test = require("node:test");
const { createServer } = require("../src/server");

async function withServer(mongoCommand, run, serverOptions = {}) {
  const events = [];
  const mongoClient =
    serverOptions.mongoClient ||
    {
      db: () => ({ command: mongoCommand }),
    };
  const server = createServer({
    mongoClient,
    logger: (level, event, fields) => events.push({ level, event, fields }),
    ...serverOptions,
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();

  try {
    await run(`http://127.0.0.1:${port}`, events);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
}

test("health endpoint reports a successful MongoDB ping", async () => {
  await withServer(async () => ({ ok: 1 }), async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/health`);

    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      status: "ok",
      service: "greenlabops-api",
      dependencies: { mongodb: "ok" },
    });
  });
});

test("readiness endpoint reports MongoDB failures as unavailable", async () => {
  await withServer(async () => {
    throw new Error("database is down");
  }, async (baseUrl, events) => {
    const response = await fetch(`${baseUrl}/readyz`);

    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), {
      status: "unavailable",
      service: "greenlabops-api",
      dependencies: { mongodb: "unavailable" },
    });
    assert.ok(events.some((entry) => entry.event === "request_failed"));
  });
});

test("nodes endpoint returns live measurements from configured lab nodes", async () => {
  await withServer(
      async () => ({ ok: 1 }),
      async (baseUrl) => {
        const response = await fetch(`${baseUrl}/api/nodes`);

        assert.equal(response.status, 200);
        assert.deepEqual(await response.json(), {
          nodes: [
            {
              name: "lab-node-01",
              status: "ok",
              metrics: { node: "lab-node-01", cpu_percent: 12 },
            },
          ],
        });
      },
      {
        nodeNames: ["lab-node-01"],
        fetchImpl: async () => ({
          ok: true,
          json: async () => ({ node: "lab-node-01", cpu_percent: 12 }),
        }),
      },
  );
});

test("remediation rejects commands and targets outside the allowlist", async () => {
  let controllerCalled = false;
  await withServer(
      async () => ({ ok: 1 }),
      async (baseUrl) => {
        const response = await fetch(`${baseUrl}/api/remediation`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            operation: "execute_command",
            node: "lab-node-01",
            command: "anything",
          }),
        });

        assert.equal(response.status, 400);
        assert.deepEqual(await response.json(), {
          error: "Invalid remediation operation or node",
        });
        assert.equal(controllerCalled, false);
      },
      {
        nodeNames: ["lab-node-01"],
        fetchImpl: async () => {
          controllerCalled = true;
          throw new Error("Should not be called");
        },
      },
  );
});

test("successful allowlisted remediation is recorded in MongoDB", async () => {
  const inserted = [];
  const mongoClient = {
      db: () => ({
        command: async () => ({ ok: 1 }),
        collection: () => ({
          insertOne: async (event) => inserted.push(event),
        }),
      }),
  };

  await withServer(
      async () => ({ ok: 1 }),
      async (baseUrl) => {
        const response = await fetch(`${baseUrl}/api/remediation`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            operation: "restart_health_service",
            node: "lab-node-01",
            trigger: "operator",
          }),
        });

        assert.equal(response.status, 200);
        assert.equal((await response.json()).status, "succeeded");
        assert.equal(inserted.length, 1);
        assert.equal(inserted[0].node, "lab-node-01");
        assert.equal(inserted[0].result, "succeeded");
      },
      {
        mongoClient,
        nodeNames: ["lab-node-01"],
        fetchImpl: async () => ({
          ok: true,
          json: async () => ({ status: "succeeded", exitCode: 0 }),
        }),
      },
  );
});

test("unknown routes return not found", async () => {
  await withServer(async () => ({ ok: 1 }), async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/unknown`);

    assert.equal(response.status, 404);
    assert.deepEqual(await response.json(), { error: "Not found" });
  });
});
