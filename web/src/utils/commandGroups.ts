import type { UiMessage } from "../types/codex";

export function isCommandMessage(message: UiMessage): boolean {
  return (
    message.messageType === "commandExecution" && !!message.commandExecution
  );
}

export function groupCommands(messages: UiMessage[]) {
  const rows: { message: UiMessage; commands: UiMessage[] }[] = [];
  for (const message of messages) {
    if (message.messageType === "worked") continue;
    const previous = rows.at(-1);
    const command = isCommandMessage(message);
    if (
      command &&
      previous?.commands.length &&
      (message.turnId && previous.message.turnId
        ? previous.message.turnId === message.turnId
        : previous.message.turnIndex === message.turnIndex)
    ) {
      previous.commands.push(message);
    } else {
      rows.push({ message, commands: command ? [message] : [] });
    }
  }
  return rows;
}

export function commandGroupStatus(commands: UiMessage[]) {
  let running = false;
  let failed = 0;
  let stopped = 0;
  for (const { commandExecution: execution } of commands) {
    if (!execution) continue;
    if (execution.status === "inProgress") running = true;
    else if (
      execution.status === "interrupted" ||
      execution.status === "declined"
    )
      stopped++;
    else if (execution.status === "failed" || execution.exitCode) failed++;
  }
  return { running, failed, stopped };
}
