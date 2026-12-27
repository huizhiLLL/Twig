export function distanceFromBottom(container: {
  scrollHeight: number;
  scrollTop: number;
  clientHeight: number;
}): number {
  return container.scrollHeight - (container.scrollTop + container.clientHeight);
}

export function bottomScrollTop(container: {
  scrollHeight: number;
  scrollTop: number;
  clientHeight: number;
}): number {
  return Math.max(
    0,
    container.scrollHeight - container.clientHeight,
  );
}

export function anchoredScrollTop(input: {
  currentScrollTop: number;
  anchorOffsetBefore: number;
  anchorOffsetAfter: number;
}): number {
  return Math.max(
    0,
    input.currentScrollTop +
      (input.anchorOffsetAfter - input.anchorOffsetBefore),
  );
}
