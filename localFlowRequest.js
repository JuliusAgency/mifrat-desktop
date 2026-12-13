// "Run the flow on this computer" (localRun.js): what the page may ask for and
// the request Claude Code gets. No Electron here, so it is tested directly.
//
// The page names only the project, the flow, the run type and the task or
// sprint (a run names its flow: flow_local_run_start takes `flow_id`). The
// request goes to a file of the app's, and the command names the Julius
// plugin's julius-flow skill and that file, so no page text reaches a shell.

const ID = /^[\w-]{1,128}$/;
/** The run types a flow runs on this computer (flow_local_run_start). */
const FLOW_RUN_TYPES = new Set(["sprint", "sprint_task", "task_fix"]);
const MAX_SPRINT_NAME = 200;

const line = (value, max) =>
  String(value || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);

/**
 * The checked request, or null when the page asked for something else.
 * @param {{ projectId?: string, projectName?: string, flowId?: string, flowName?: string, runType?: string, taskId?: string, sprintName?: string, title?: string }} req
 */
function parseFlowRequest(req) {
  const projectId = String(req?.projectId || "");
  const runType = String(req?.runType || "");
  const flowId = String(req?.flowId || "");
  if (!ID.test(projectId) || !ID.test(flowId) || !FLOW_RUN_TYPES.has(runType)) return null;
  const isSprint = runType === "sprint";
  // A sprint name is one line of data, as long as the server takes.
  const rawSprint = isSprint ? String(req?.sprintName || "").replace(/\s+/g, " ").trim() : "";
  if (isSprint && (!rawSprint || rawSprint.length > MAX_SPRINT_NAME)) return null;
  const taskId = isSprint ? "" : String(req?.taskId || "");
  if (!isSprint && !ID.test(taskId)) return null;
  return {
    projectId,
    projectName: line(req?.projectName, 200),
    flowId,
    flowName: line(req?.flowName, 200),
    runType,
    isSprint,
    taskId,
    sprintName: rawSprint,
    title: line(req?.title, 200) || (isSprint ? rawSprint : "Mifrat task"),
  };
}

/**
 * The request file's text: the exact flow_local_run_start values.
 * @param {NonNullable<ReturnType<typeof parseFlowRequest>>} r
 * @param {string} device
 */
function flowRequestText(r, device) {
  return [
    "# Run a flow on this computer",
    "",
    "Started from the Mifrat desktop app. Use the julius-flow skill (Julius plugin):",
    "start the run with flow_local_run_start using exactly these values, then walk it.",
    "",
    `- project_id: ${r.projectId}`,
    ...(r.projectName ? [`- project: ${r.projectName}`] : []),
    `- flow_id: ${r.flowId}`,
    ...(r.flowName ? [`- flow: ${r.flowName}`] : []),
    `- run_type: ${r.runType}`,
    r.isSprint ? `- sprint_name: ${r.sprintName}` : `- task_id: ${r.taskId}`,
    ...(r.isSprint ? [] : [`- task: ${r.title}`]),
    `- device: ${line(device, 120)}`,
    "",
  ].join("\n");
}

/** What Claude Code is asked: the skill, and the file the app wrote. */
const flowAsk = (/** @type {string} */ file) =>
  `/julius:julius-flow Run the flow this file names: ${file}`;

module.exports = { parseFlowRequest, flowRequestText, flowAsk, FLOW_RUN_TYPES };
