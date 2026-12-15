// Docket for assistants: what the two functions read and write in the database. The rules are assistants.ts.
import type { ServiceClient } from "./service-client.ts";
import { assistantSetting, storedAbilities, type AssistantAbility, type AssistantSetting } from "./assistants.ts";
import { DEFAULT_TERMS, TERM_KEYS, type Terms } from "./terms.ts";

export interface AssistantSettings {
  assistants: AssistantSetting;
  abilities: AssistantAbility[];
  terms: Terms;
}

/** The organisation's assistants switch, what it allows, and its words for each level. Throws on a read error. */
export async function assistantSettings(serviceClient: Pick<ServiceClient, "from">): Promise<AssistantSettings> {
  const { data, error } = await serviceClient
    .from("organisations")
    .select("assistants, assistant_abilities, client_term, clients_term, engagement_term, engagements_term, folder_term, folders_term")
    .order("created_at")
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  const row = (data ?? {}) as Record<string, unknown>;
  const terms = { ...DEFAULT_TERMS };
  for (const key of TERM_KEYS) {
    const word = row[`${key}_term`];
    if (typeof word === "string" && word.trim()) terms[key] = word;
  }
  return { assistants: assistantSetting(row.assistants), abilities: storedAbilities(row.assistant_abilities), terms };
}
