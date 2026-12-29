import assert from "node:assert/strict";
import test from "node:test";
import {
  commandGroupStatus,
  groupCommands,
} from "../web/src/utils/commandGroups.ts";

function command(id, turnId = "first") {
  return {
    id,
    turnId,
    messageType: "commandExecution",
    commandExecution: { status: "completed" },
  };
}

test("consecutive commands collapse and reflect running, failed and interrupted results", () => {
  const messages = Array.from({ length: 15 }, (_, index) =>
    command(String(index)),
  );
  messages[1].commandExecution.status = "failed";
  messages[3].commandExecution.exitCode = 1;
  messages[5].commandExecution.status = "interrupted";
  messages[14].commandExecution.status = "inProgress";
  const rows = groupCommands(messages);
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0].commands, messages);
  assert.deepEqual(commandGroupStatus(rows[0].commands), {
    running: true,
    failed: 2,
    stopped: 1,
  });
  messages[14].commandExecution.status = "completed";
  assert.equal(commandGroupStatus(rows[0].commands).running, false);
});

test("command summaries stop at replies and turn boundaries", () => {
  const rows = groupCommands([
    command("one"),
    { messageType: "worked" },
    command("two"),
    { id: "reply", role: "assistant", text: "progress" },
    command("three"),
    command("four", "second"),
    command("five", "second"),
  ]);
  assert.deepEqual(
    rows.map((row) => row.commands.length),
    [2, 0, 1, 2],
  );
  assert.deepEqual(
    rows.map((row) => row.message.id),
    ["one", "reply", "three", "four"],
  );
});
