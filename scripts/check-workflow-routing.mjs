#!/usr/bin/env node
/**
 * Verifies branch routing, prod ref guards, top-level read-only permissions, and pre-publish
 * build provenance attestation ordering across GitHub Actions workflows under `.github/workflows/`.
 *
 * Usage:
 *   node scripts/check-workflow-routing.mjs [workflows-dir]
 */
import console from 'node:console';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const defaultWorkflowsDir = join(root, '.github', 'workflows');

function getIndent(line) {
  let indent = 0;
  while (indent < line.length && line[indent] === ' ') {
    indent += 1;
  }
  return indent;
}

function stripInlineComment(value) {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < value.length; i += 1) {
    const ch = value[i];
    if (ch === "'" && !inDouble) {
      inSingle = !inSingle;
    } else if (ch === '"' && !inSingle) {
      inDouble = !inDouble;
    } else if (ch === '#' && !inSingle && !inDouble && (i === 0 || /\s/.test(value[i - 1]))) {
      return value.slice(0, i).trim();
    }
  }
  return value.trim();
}

function unquote(value) {
  const trimmed = value.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function parseInlineArray(raw) {
  const trimmed = stripInlineComment(raw);
  if (!trimmed.startsWith('[') || !trimmed.endsWith(']')) {
    return null;
  }
  const inner = trimmed.slice(1, -1).trim();
  if (!inner) {
    return [];
  }
  return inner.split(',').map((item) => unquote(item));
}

function readBlockScalar(lines, startIndex, parentIndent) {
  const collected = [];
  let index = startIndex;
  while (index < lines.length) {
    const line = lines[index];
    const trimmed = line.trim();
    if (!trimmed) {
      collected.push('');
      index += 1;
      continue;
    }
    const indent = getIndent(line);
    if (indent <= parentIndent) {
      break;
    }
    collected.push(line.slice(parentIndent + 2));
    index += 1;
  }
  return { text: collected.join('\n').trim(), nextIndex: index };
}

function readSectionLines(lines, sectionKey) {
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    if (getIndent(line) === 0) {
      const match = new RegExp(`^${sectionKey}\\s*:(.*)$`).exec(trimmed);
      if (match) {
        const inlineRest = stripInlineComment(match[1] ?? '');
        const body = [];
        let j = i + 1;
        while (j < lines.length) {
          const next = lines[j];
          const nextTrimmed = next.trim();
          if (nextTrimmed && !nextTrimmed.startsWith('#') && getIndent(next) === 0) {
            break;
          }
          body.push(next);
          j += 1;
        }
        return { found: true, inlineRest, body };
      }
    }
  }
  return { found: false, inlineRest: '', body: [] };
}

function parseTopLevelPermissions(lines) {
  const section = readSectionLines(lines, 'permissions');
  if (!section.found) {
    return null;
  }
  if (section.inlineRest) {
    return { _inline: section.inlineRest };
  }
  const perms = {};
  for (const line of section.body) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const match = /^([A-Za-z0-9_-]+)\s*:(.*)$/.exec(trimmed);
    if (match) {
      perms[match[1]] = unquote(stripInlineComment(match[2]));
    }
  }
  return perms;
}

function parseOnTriggers(lines) {
  const section = readSectionLines(lines, 'on');
  const triggers = {};
  if (!section.found) {
    return triggers;
  }

  const inlineArr = parseInlineArray(section.inlineRest);
  if (inlineArr) {
    for (const item of inlineArr) {
      triggers[item] = {};
    }
    return triggers;
  }
  if (section.inlineRest) {
    triggers[unquote(section.inlineRest)] = {};
    return triggers;
  }

  let triggerIndent = null;
  let currentTrigger = null;

  for (let i = 0; i < section.body.length; i += 1) {
    const line = section.body[i];
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const indent = getIndent(line);

    if (triggerIndent === null) {
      triggerIndent = indent;
    }

    if (indent === triggerIndent) {
      const match = /^([A-Za-z0-9_-]+)\s*:(.*)$/.exec(trimmed);
      if (match) {
        currentTrigger = {};
        triggers[match[1]] = currentTrigger;
      }
      continue;
    }

    if (currentTrigger && indent > triggerIndent) {
      const propMatch = /^([A-Za-z0-9_-]+)\s*:(.*)$/.exec(trimmed);
      if (!propMatch) continue;
      const [, key, rawRest] = propMatch;
      const rest = stripInlineComment(rawRest);
      const inlineList = parseInlineArray(rest);
      if (inlineList !== null) {
        currentTrigger[key] = inlineList;
        continue;
      }
      if (rest) {
        currentTrigger[key] = unquote(rest);
        continue;
      }
      // Look ahead for block list items (e.g. `branches:\n  - prod`)
      const listItems = [];
      let j = i + 1;
      while (j < section.body.length) {
        const nextLine = section.body[j];
        const nextTrimmed = nextLine.trim();
        if (!nextTrimmed || nextTrimmed.startsWith('#')) {
          j += 1;
          continue;
        }
        const nextIndent = getIndent(nextLine);
        if (nextIndent <= indent) {
          break;
        }
        const itemMatch = /^-\s+(.*)$/.exec(nextTrimmed);
        if (itemMatch) {
          listItems.push(unquote(stripInlineComment(itemMatch[1])));
        }
        j += 1;
      }
      if (listItems.length > 0) {
        currentTrigger[key] = listItems;
        i = j - 1;
      }
    }
  }

  return triggers;
}

function parseSteps(bodyLines, stepsIndent) {
  const steps = [];
  let currentStep = null;
  let stepItemIndent = null;

  for (let i = 0; i < bodyLines.length; i += 1) {
    const line = bodyLines[i];
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const indent = getIndent(line);
    if (indent <= stepsIndent) {
      break;
    }

    if (stepItemIndent === null && trimmed.startsWith('-')) {
      stepItemIndent = indent;
    }

    if (indent === stepItemIndent && /^-\s+/.test(trimmed)) {
      currentStep = { name: '', uses: '', run: '' };
      steps.push(currentStep);
      const afterDash = trimmed.replace(/^-\s+/, '');
      const propMatch = /^([A-Za-z0-9_-]+)\s*:(.*)$/.exec(afterDash);
      if (propMatch) {
        const [, key, rawRest] = propMatch;
        const rest = stripInlineComment(rawRest);
        if (key === 'run' && /^[|>][+-]?\d*$/.test(rest)) {
          const block = readBlockScalar(bodyLines, i + 1, indent);
          currentStep.run = block.text;
          i = block.nextIndex - 1;
        } else if (key === 'name' || key === 'uses' || key === 'run') {
          currentStep[key] = unquote(rest);
        }
      }
      continue;
    }

    if (currentStep && stepItemIndent !== null && indent > stepItemIndent) {
      const propMatch = /^([A-Za-z0-9_-]+)\s*:(.*)$/.exec(trimmed);
      if (!propMatch) continue;
      const [, key, rawRest] = propMatch;
      const rest = stripInlineComment(rawRest);
      if (key === 'run' && /^[|>][+-]?\d*$/.test(rest)) {
        const block = readBlockScalar(bodyLines, i + 1, indent);
        currentStep.run = block.text;
        i = block.nextIndex - 1;
      } else if (key === 'name' || key === 'uses' || key === 'run') {
        currentStep[key] = unquote(rest);
      }
    }
  }

  return steps;
}

function parseJobs(lines) {
  const section = readSectionLines(lines, 'jobs');
  const jobs = {};
  if (!section.found) {
    return jobs;
  }

  let jobIndent = null;
  let currentJob = null;
  let propIndent = null;

  for (let i = 0; i < section.body.length; i += 1) {
    const line = section.body[i];
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const indent = getIndent(line);

    if (jobIndent === null) {
      jobIndent = indent;
    }

    if (indent === jobIndent) {
      const jobMatch = /^([A-Za-z0-9_.-]+|"[^"]+"|'[^']+')\s*:/.exec(trimmed);
      if (jobMatch) {
        const id = unquote(jobMatch[1]);
        currentJob = { id, ifExpr: '', steps: [] };
        jobs[id] = currentJob;
        propIndent = null;
      }
      continue;
    }

    if (currentJob && indent > jobIndent) {
      if (propIndent === null) {
        propIndent = indent;
      }

      if (indent === propIndent) {
        const propMatch = /^([A-Za-z0-9_-]+)\s*:(.*)$/.exec(trimmed);
        if (!propMatch) continue;
        const [, key, rawRest] = propMatch;
        const rest = stripInlineComment(rawRest);

        if (key === 'if') {
          if (/^[|>][+-]?\d*$/.test(rest)) {
            const block = readBlockScalar(section.body, i + 1, indent);
            currentJob.ifExpr = block.text.replace(/\s+/g, ' ').trim();
            i = block.nextIndex - 1;
          } else {
            currentJob.ifExpr = unquote(rest);
          }
        } else if (key === 'steps') {
          currentJob.steps = parseSteps(section.body.slice(i + 1), indent);
        }
      }
    }
  }

  return jobs;
}

/**
 * Parses a GitHub Actions workflow YAML string into top-level permissions, triggers, and jobs.
 */
export function parseWorkflowDocument(content) {
  const lines = content.replace(/\r\n?/g, '\n').split('\n');
  return {
    permissions: parseTopLevelPermissions(lines),
    on: parseOnTriggers(lines),
    jobs: parseJobs(lines),
  };
}

function checkReadOnlyTopLevelPermissions(doc, displayPath, violations) {
  const perms = doc.permissions;
  const keys = perms ? Object.keys(perms) : [];
  if (!perms || keys.length !== 1 || perms.contents !== 'read') {
    violations.push({
      file: displayPath,
      reason: 'top-level `permissions` must be restricted to `contents: read`',
    });
  }
}

function checkProdJobGuard(job, jobId, displayPath, hasWorkflowRun, violations) {
  if (!job) {
    violations.push({
      file: displayPath,
      reason: `missing required job "${jobId}"`,
    });
    return;
  }

  const expr = job.ifExpr ?? '';
  if (!expr.includes("github.ref == 'refs/heads/prod'")) {
    violations.push({
      file: displayPath,
      reason: `job "${jobId}" must guard workflow_dispatch/ref execution with \`github.ref == 'refs/heads/prod'\``,
    });
  }

  if (hasWorkflowRun && !expr.includes("github.event.workflow_run.head_branch == 'prod'")) {
    violations.push({
      file: displayPath,
      reason: `job "${jobId}" must guard workflow_run execution with \`github.event.workflow_run.head_branch == 'prod'\``,
    });
  }
}

function checkPrePublishAttestation(job, jobId, displayPath, publishPattern, violations) {
  if (!job) {
    return;
  }

  const attestIndex = job.steps.findIndex((step) =>
    /^actions\/attest-build-provenance@/.test(step.uses),
  );
  const publishIndex = job.steps.findIndex((step) => publishPattern.test(step.run));

  if (attestIndex === -1) {
    violations.push({
      file: displayPath,
      reason: `job "${jobId}" must run \`actions/attest-build-provenance\` before publishing release assets`,
    });
    return;
  }

  if (publishIndex === -1) {
    violations.push({
      file: displayPath,
      reason: `job "${jobId}" is missing the expected release publish step`,
    });
    return;
  }

  if (attestIndex >= publishIndex) {
    violations.push({
      file: displayPath,
      reason: `job "${jobId}" must run \`actions/attest-build-provenance\` before uploading or publishing release assets`,
    });
  }
}

function loadWorkflowFile(workflowsDir, filename, violations) {
  const absPath = join(workflowsDir, filename);
  const displayPath = relative(root, absPath).replace(/\\/g, '/');
  if (!existsSync(absPath)) {
    violations.push({
      file: displayPath,
      reason: `required workflow file "${filename}" is missing`,
    });
    return null;
  }
  const raw = readFileSync(absPath, 'utf8');
  return { displayPath, raw, doc: parseWorkflowDocument(raw) };
}

/**
 * Validates branch routing, prod ref guards, and pre-publish attestation ordering across workflows.
 */
export function checkWorkflowRouting(workflowsDir = defaultWorkflowsDir) {
  const violations = [];
  let checkedFiles = 0;

  // 1. ci.yml
  const ci = loadWorkflowFile(workflowsDir, 'ci.yml', violations);
  if (ci) {
    checkedFiles += 1;
    checkReadOnlyTopLevelPermissions(ci.doc, ci.displayPath, violations);
    const pushBranches = Array.isArray(ci.doc.on.push?.branches) ? ci.doc.on.push.branches : [];
    if (!pushBranches.includes('main') || !pushBranches.includes('prod')) {
      violations.push({
        file: ci.displayPath,
        reason: '`on.push.branches` must include both `main` and `prod`',
      });
    }
  }

  // 2. convex-deploy.yml
  const convexDeploy = loadWorkflowFile(workflowsDir, 'convex-deploy.yml', violations);
  if (convexDeploy) {
    checkedFiles += 1;
    checkReadOnlyTopLevelPermissions(convexDeploy.doc, convexDeploy.displayPath, violations);
    const workflowRunBranches = Array.isArray(convexDeploy.doc.on.workflow_run?.branches)
      ? convexDeploy.doc.on.workflow_run.branches
      : [];
    const pushBranches = Array.isArray(convexDeploy.doc.on.push?.branches)
      ? convexDeploy.doc.on.push.branches
      : [];
    const automatedBranches = [...workflowRunBranches, ...pushBranches];

    if (!automatedBranches.includes('prod')) {
      violations.push({
        file: convexDeploy.displayPath,
        reason: 'must target branch `prod` via `on.workflow_run.branches` or `on.push.branches`',
      });
    }
    if (automatedBranches.includes('main')) {
      violations.push({
        file: convexDeploy.displayPath,
        reason: 'must not trigger automated production deploys on `main`',
      });
    }

    const hasWorkflowRun = Boolean(convexDeploy.doc.on.workflow_run);
    checkProdJobGuard(
      convexDeploy.doc.jobs.verify,
      'verify',
      convexDeploy.displayPath,
      hasWorkflowRun,
      violations,
    );
    checkProdJobGuard(
      convexDeploy.doc.jobs.deploy,
      'deploy',
      convexDeploy.displayPath,
      hasWorkflowRun,
      violations,
    );
  }

  // 3. release.yml
  const release = loadWorkflowFile(workflowsDir, 'release.yml', violations);
  if (release) {
    checkedFiles += 1;
    checkReadOnlyTopLevelPermissions(release.doc, release.displayPath, violations);
    const workflowRunBranches = Array.isArray(release.doc.on.workflow_run?.branches)
      ? release.doc.on.workflow_run.branches
      : [];
    const pushBranches = Array.isArray(release.doc.on.push?.branches)
      ? release.doc.on.push.branches
      : [];
    const automatedBranches = [...workflowRunBranches, ...pushBranches];

    if (!automatedBranches.includes('prod')) {
      violations.push({
        file: release.displayPath,
        reason: 'must target branch `prod` via `on.workflow_run.branches` or `on.push.branches`',
      });
    }
    if (automatedBranches.includes('main')) {
      violations.push({
        file: release.displayPath,
        reason: 'must not trigger automated releases on `main`',
      });
    }

    const hasWorkflowRun = Boolean(release.doc.on.workflow_run);
    checkProdJobGuard(release.doc.jobs.tag, 'tag', release.displayPath, hasWorkflowRun, violations);
    checkPrePublishAttestation(
      release.doc.jobs.tag,
      'tag',
      release.displayPath,
      /\bgh\s+release\s+(?:create|upload|edit)\b/,
      violations,
    );
  }

  // 4. android-release.yml
  const androidRelease = loadWorkflowFile(workflowsDir, 'android-release.yml', violations);
  if (androidRelease) {
    checkedFiles += 1;
    checkReadOnlyTopLevelPermissions(androidRelease.doc, androidRelease.displayPath, violations);
    if (androidRelease.doc.on.push) {
      violations.push({
        file: androidRelease.displayPath,
        reason: 'must remain manually triggered (`workflow_dispatch`) without a `push` trigger',
      });
    }
    checkProdJobGuard(
      androidRelease.doc.jobs.build,
      'build',
      androidRelease.displayPath,
      false,
      violations,
    );
    checkProdJobGuard(
      androidRelease.doc.jobs.publish,
      'publish',
      androidRelease.displayPath,
      false,
      violations,
    );
    checkPrePublishAttestation(
      androidRelease.doc.jobs.publish,
      'publish',
      androidRelease.displayPath,
      /\bgh\s+release\s+upload\b/,
      violations,
    );
    const publishSteps = androidRelease.doc.jobs.publish?.steps ?? [];
    const viewIndex = publishSteps.findIndex((step) => /\bgh\s+release\s+view\b/.test(step.run));
    const attestIndex = publishSteps.findIndex((step) =>
      /^actions\/attest-build-provenance@/.test(step.uses),
    );
    if (viewIndex === -1 || (attestIndex !== -1 && viewIndex >= attestIndex)) {
      violations.push({
        file: androidRelease.displayPath,
        reason:
          'job "publish" must verify the existing release with `gh release view` before attesting provenance',
      });
    }
  }

  // 5. promote-prod.yml (optional in custom test fixtures, validated when present)
  const promotePath = join(workflowsDir, 'promote-prod.yml');
  if (existsSync(promotePath)) {
    const promote = loadWorkflowFile(workflowsDir, 'promote-prod.yml', violations);
    if (promote) {
      checkedFiles += 1;
      checkReadOnlyTopLevelPermissions(promote.doc, promote.displayPath, violations);
      if (!promote.doc.on.workflow_dispatch || promote.doc.on.push) {
        violations.push({
          file: promote.displayPath,
          reason: 'must trigger only on manual `workflow_dispatch` (no `push` trigger)',
        });
      }
      if (/\bgit\s+push\b/.test(promote.raw)) {
        violations.push({
          file: promote.displayPath,
          reason: 'must open or update a promotion pull request instead of pushing directly',
        });
      }
    }
  }

  return { fileCount: checkedFiles, violations };
}

const isDirectRun =
  process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  const targetDir = process.argv[2] ? resolve(process.cwd(), process.argv[2]) : defaultWorkflowsDir;
  const { fileCount, violations } = checkWorkflowRouting(targetDir);

  if (violations.length > 0) {
    console.error('Workflow routing and attestation policy check failed:');
    for (const violation of violations) {
      console.error(`  - ${violation.file}: ${violation.reason}`);
    }
    process.exit(1);
  }

  console.log(
    `Checked ${fileCount} workflow file(s): branch routing, prod ref guards, and pre-publish attestation ordering are valid.`,
  );
}
