// Journal and map links (#397): the titles of the journal leads the discovered map's journal markers
// remember, sent with the map so the page can name them. Only leads the party's journal holds are
// named; a marker never names anything the journal does not already show.
import type { AutomapData, AutomapFloor } from "./automap.js";
import type { JournalLead } from "../src/runtime/adventure-log.js";

export interface LinkedLead { title: string; done?: true }

function floorsOf(maps: AutomapData): AutomapFloor[] {
  return Object.values(maps).flatMap((area) => [area, ...Object.values(area.floors ?? {})]);
}

export function linkedLeads(maps: AutomapData, leads: readonly JournalLead[]): Record<string, LinkedLead> {
  const ids = new Set(floorsOf(maps).flatMap((floor) => (floor.markers ?? []).flatMap((marker) => marker.leads ?? [])));
  const linked: Record<string, LinkedLead> = {};
  for (const lead of leads) {
    if (!ids.has(lead.id) || linked[lead.id]) continue;
    linked[lead.id] = lead.status === "turned-in" ? { title: lead.title, done: true } : { title: lead.title };
  }
  return linked;
}
