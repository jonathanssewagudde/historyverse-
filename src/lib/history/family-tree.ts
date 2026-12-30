/**
 * Layout of a family tree. Pure and deterministic: the same people and links always give the
 * same drawing. Only links that exist are drawn. People with no known connection to each other
 * form separate groups, because a gap in the record must stay visible as a gap.
 */

export interface TreePerson {
  id: string;
  /** Chronological key (birth, else reign, else death) used to order siblings; null if unknown. */
  order: number | null;
}

export interface TreeLink {
  from: string;
  to: string;
  type: "PARENT_OF" | "SPOUSE_OF";
  /** Drawn dashed: traditional, probable, uncertain or disputed. */
  tentative: boolean;
}

export interface PlacedPerson {
  id: string;
  x: number;
  y: number;
  generation: number;
}

export interface PlacedLine {
  /** SVG path data. */
  d: string;
  tentative: boolean;
  type: TreeLink["type"];
}

export interface TreeGroup {
  people: PlacedPerson[];
  lines: PlacedLine[];
  width: number;
  height: number;
}

export interface TreeLayout {
  groups: TreeGroup[];
  /** Parent links that contradict others (someone would be their own ancestor); not drawn. */
  contradictions: TreeLink[];
}

export const NODE = { width: 276, height: 100, gapX: 28, gapY: 60 } as const;

function withoutCycles(ids: string[], parents: TreeLink[]) {
  const kept: TreeLink[] = [];
  const contradictions: TreeLink[] = [];
  const children = new Map<string, string[]>(ids.map((id) => [id, []]));
  const reaches = (from: string, target: string) => {
    const stack = [from];
    const seen = new Set<string>();
    while (stack.length > 0) {
      const id = stack.pop()!;
      if (id === target) return true;
      if (seen.has(id)) continue;
      seen.add(id);
      stack.push(...(children.get(id) ?? []));
    }
    return false;
  };
  for (const link of parents) {
    if (link.from === link.to || reaches(link.to, link.from)) contradictions.push(link);
    else {
      children.get(link.from)!.push(link.to);
      kept.push(link);
    }
  }
  return { kept, contradictions };
}

function groupsOf(ids: string[], links: TreeLink[]): string[][] {
  const root = new Map(ids.map((id) => [id, id]));
  const find = (id: string): string => {
    let r = id;
    while (root.get(r) !== r) r = root.get(r)!;
    root.set(id, r);
    return r;
  };
  for (const l of links) root.set(find(l.from), find(l.to));
  const groups = new Map<string, string[]>();
  for (const id of ids) {
    const r = find(id);
    groups.set(r, [...(groups.get(r) ?? []), id]);
  }
  return [...groups.values()];
}

function generationsOf(ids: string[], parents: TreeLink[], spouses: TreeLink[]) {
  const gen = new Map(ids.map((id) => [id, 0]));
  // Relax until stable: a child is below its parents, and spouses share a row. Without cycles
  // this settles; the bound only guards against spouses who are also ancestor and descendant.
  for (let round = 0; round <= ids.length * 2; round++) {
    let changed = false;
    const raise = (id: string, to: number) => {
      if (gen.get(id)! < to) {
        gen.set(id, to);
        changed = true;
      }
    };
    for (const l of parents) raise(l.to, gen.get(l.from)! + 1);
    for (const l of spouses) {
      raise(l.from, gen.get(l.to)!);
      raise(l.to, gen.get(l.from)!);
    }
    if (!changed) break;
  }
  // Someone with no known parents sits just above their first child, not at the very top.
  const hasParent = new Set(parents.map((l) => l.to));
  const married = new Set(spouses.flatMap((l) => [l.from, l.to]));
  for (const id of ids) {
    if (hasParent.has(id) || married.has(id)) continue;
    const kids = parents.filter((l) => l.from === id).map((l) => gen.get(l.to)!);
    if (kids.length > 0) gen.set(id, Math.max(gen.get(id)!, Math.min(...kids) - 1));
  }
  const top = Math.min(...gen.values());
  for (const [id, g] of gen) gen.set(id, g - top);
  return gen;
}

function layoutGroup(
  ids: string[],
  order: Map<string, number>,
  parents: TreeLink[],
  spouses: TreeLink[],
): TreeGroup {
  const gen = generationsOf(ids, parents, spouses);
  const step = NODE.width + NODE.gapX;
  const parentsOf = (id: string) => parents.filter((l) => l.to === id).map((l) => l.from);
  const childrenOf = (id: string) => parents.filter((l) => l.from === id).map((l) => l.to);
  const spousesOf = (id: string) =>
    spouses.flatMap((l) => (l.from === id ? [l.to] : l.to === id ? [l.from] : []));

  const rows: string[][] = [];
  for (const id of ids) (rows[gen.get(id)!] ??= []).push(id);
  const x = new Map<string, number>();
  const byAge = (a: string, b: string) => order.get(a)! - order.get(b)! || a.localeCompare(b);
  for (const row of rows) row.sort(byAge).forEach((id, i) => x.set(id, i * step));

  const mean = (list: string[]) => list.reduce((n, id) => n + x.get(id)!, 0) / list.length;
  const place = (row: string[], wish: (id: string) => number) => {
    // Couples move as one block, so partners always stay next to each other.
    const blocks: { ids: string[]; at: number }[] = [];
    const used = new Set<string>();
    for (const id of row) {
      if (used.has(id)) continue;
      const block = [id];
      used.add(id);
      for (const s of spousesOf(id)) {
        if (row.includes(s) && !used.has(s)) {
          block.push(s);
          used.add(s);
        }
      }
      block.sort((a, b) => wish(a) - wish(b) || byAge(a, b));
      const centre = block.reduce((n, b) => n + wish(b), 0) / block.length;
      blocks.push({ ids: block, at: centre - ((block.length - 1) * step) / 2 });
    }
    blocks.sort((a, b) => a.at - b.at || byAge(a.ids[0]!, b.ids[0]!));
    const starts: number[] = [];
    let edge = -Infinity;
    for (const b of blocks) {
      const start = Math.max(b.at, edge);
      starts.push(start);
      edge = start + b.ids.length * step;
    }
    // Pushing right for spacing skews the row; shift it back by the average push.
    const skew = blocks.reduce((n, b, i) => n + (starts[i]! - b.at), 0) / blocks.length;
    blocks.forEach((b, i) => b.ids.forEach((id, k) => x.set(id, starts[i]! - skew + k * step)));
  };
  for (let sweep = 0; sweep < 6; sweep++) {
    for (const row of rows.slice(1)) {
      place(row, (id) => (parentsOf(id).length > 0 ? mean(parentsOf(id)) : x.get(id)!));
    }
    for (const row of [...rows].reverse().slice(1)) {
      place(row, (id) => (childrenOf(id).length > 0 ? mean(childrenOf(id)) : x.get(id)!));
    }
  }

  const left = Math.min(...x.values());
  const people = ids.map((id) => ({
    id,
    x: Math.round(x.get(id)! - left),
    y: gen.get(id)! * (NODE.height + NODE.gapY),
    generation: gen.get(id)!,
  }));
  const at = new Map(people.map((p) => [p.id, p]));
  const lines: PlacedLine[] = [];
  for (const l of spouses) {
    const [a, b] = [at.get(l.from)!, at.get(l.to)!].sort((p, q) => p.x - q.x) as [
      PlacedPerson,
      PlacedPerson,
    ];
    lines.push({
      type: "SPOUSE_OF",
      tentative: l.tentative,
      d: `M${a.x + NODE.width} ${a.y + NODE.height / 2}H${b.x}`,
    });
  }
  for (const l of parents) {
    const p = at.get(l.from)!;
    const c = at.get(l.to)!;
    const fromX = p.x + NODE.width / 2;
    const fromY = p.y + NODE.height;
    const toX = c.x + NODE.width / 2;
    if (Math.abs(fromX - toX) <= 4) {
      lines.push({ type: "PARENT_OF", tentative: l.tentative, d: `M${toX} ${fromY}V${c.y}` });
      continue;
    }
    const bend = c.y - NODE.gapY / 2;
    lines.push({
      type: "PARENT_OF",
      tentative: l.tentative,
      d: `M${fromX} ${fromY}V${bend}H${toX}V${c.y}`,
    });
  }
  return {
    people,
    lines,
    width: Math.max(...people.map((p) => p.x)) + NODE.width,
    height: Math.max(...people.map((p) => p.y)) + NODE.height,
  };
}

export function layoutFamilyTree(people: TreePerson[], links: TreeLink[]): TreeLayout {
  const ids = people.map((p) => p.id);
  const known = new Set(ids);
  const usable = links.filter((l) => known.has(l.from) && known.has(l.to));
  const { kept, contradictions } = withoutCycles(
    ids,
    usable.filter((l) => l.type === "PARENT_OF"),
  );
  const spouses = usable.filter((l) => l.type === "SPOUSE_OF" && l.from !== l.to);
  const order = new Map(people.map((p) => [p.id, p.order ?? Number.MAX_SAFE_INTEGER]));
  const groups = groupsOf(ids, [...kept, ...spouses])
    .map((group) => {
      const inGroup = new Set(group);
      return {
        first: Math.min(...group.map((id) => order.get(id)!)),
        layout: layoutGroup(
          group,
          order,
          kept.filter((l) => inGroup.has(l.from)),
          spouses.filter((l) => inGroup.has(l.from)),
        ),
      };
    })
    .sort((a, b) => a.first - b.first || b.layout.people.length - a.layout.people.length)
    .map((g) => g.layout);
  return { groups, contradictions };
}
