/** The part of WebMCP this page uses. Chrome 152 moved it from `navigator` to `document`. Most browsers do not have it yet. */
interface ModelContext {
  registerTool(tool: {
    readonly name: string;
    readonly description: string;
    readonly inputSchema: object;
    readonly annotations: { readonly readOnlyHint: boolean };
    readonly execute: (input: Record<string, unknown>) => unknown;
  }): Promise<void>;
}

const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];
const tidy = (text: string) => text.replace(/\s+/g, " ").trim();
const textOf = (selector: string, root: ParentNode = document) => tidy(root.querySelector(selector)?.textContent ?? "");
const linksIn = (root: ParentNode) => [...root.querySelectorAll("a")].map((link) => ({ label: tidy(link.textContent), url: link.href }));

function goTo(id: unknown): object {
  const section = all("main section[id]").find((candidate) => candidate.id === id);
  if (!section) return { ok: false, reason: "There is no such section." };
  section.scrollIntoView({ block: "start" });
  section.tabIndex = -1;
  section.focus({ preventScroll: true });
  return { ok: true };
}

/**
 * Lets an AI assistant in the browser ask for parts of the CV. The answers are read from the page, so an assistant
 * never learns anything that a visitor does not see, and gets no rating of the person.
 */
function registerProfileTools(modelContext: ModelContext): void {
  const add = (name: string, description: string, execute: (input: Record<string, unknown>) => unknown, properties: object = {}, readOnlyHint = true) =>
    modelContext
      .registerTool({ name, description, inputSchema: { type: "object", properties, required: Object.keys(properties) }, annotations: { readOnlyHint }, execute })
      .catch((error: unknown) => console.warn(`The tool ${name} is not available.`, error));

  void add("get_profile_summary", "Returns the introduction and the summary of Lars Moelleken's CV and the day it was last changed.", () => ({
    name: textOf("h1").replace(textOf("#role"), "").trim(), role: textOf("#role"), introduction: textOf("#lead"), summary: textOf("#about p"), updated: document.querySelector("time")?.dateTime,
  }));
  void add("list_open_source_projects", "Returns the open-source projects in Lars Moelleken's CV with descriptions and links.", () => (
    all("[data-project]").map((project) => ({ name: project.dataset.project, description: textOf("p", project), links: linksIn(project) }))
  ));
  void add("list_core_skills", "Returns the skills in Lars Moelleken's CV, grouped by area.", () => (
    all("[data-skills]").map((area) => ({ area: area.dataset.skills, skills: textOf("dd", area).split(", ") }))
  ));
  void add("get_contact_options", "Returns Lars Moelleken's public email address and profiles.", () => linksIn(document.querySelector("#contact")!));
  void add("navigate_section", "Scrolls to a section of the CV.", ({ section }) => goTo(section), {
    section: { type: "string", enum: all("main section[id]").map(({ id }) => id) },
  }, false);
}

const { modelContext } = document as Document & { readonly modelContext?: ModelContext };
if (modelContext) registerProfileTools(modelContext);
