export interface SplitMilestoneTitle {
  /** Bracket prefix such as "GB1" from "[GB1] 물류 …"; null when the title has none. */
  tag: string | null;
  label: string;
}

const PREFIX_PATTERN = /^\s*\[([^\]]{1,12})\]\s*(.*)$/;

/** Separates a leading "[TAG]" so the tag can be shown as a chip and the remaining label gets the space. */
export function splitMilestoneTitle(title: string): SplitMilestoneTitle {
  const match = title.match(PREFIX_PATTERN);
  if (!match || !match[2].trim()) return { tag: null, label: title };
  return { tag: match[1].trim(), label: match[2].trim() };
}
