'use strict';
/**
 * StoryForge — project library: CRUD on data/projects.json, render jobs,
 * recoverable delete (archive), never-overwrite output files.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { DATA_DIR, OUTPUT_DIR } = require('./constants');
const log = require('./logger');

const LIB_FILE = path.join(DATA_DIR, 'library.json');

function loadLib() {
  try {
    return JSON.parse(fs.readFileSync(LIB_FILE, 'utf8'));
  } catch {
    return { projects: [], archived: [] };
  }
}

function saveLib(lib) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = LIB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(lib, null, 2));
  fs.renameSync(tmp, LIB_FILE);
}

function createProject(name, topic) {
  const lib = loadLib();
  const id = 'p_' + crypto.randomBytes(6).toString('hex');
  const proj = {
    id,
    name: name || 'Untitled Short',
    topic: topic || '',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    stage: 'idea', // idea → script → storyboard → render → done
    idea: null,
    script: null,
    kit: null,
    renders: [],
    research: null
  };
  lib.projects.push(proj);
  saveLib(lib);
  log.info('library', `project created: ${id} "${proj.name}"`);
  return proj;
}

function getProject(id) {
  const lib = loadLib();
  return lib.projects.find(p => p.id === id) || lib.archived.find(p => p.id === id) || null;
}

function updateProject(id, patch) {
  const lib = loadLib();
  const idx = lib.projects.findIndex(p => p.id === id);
  if (idx === -1) throw new Error('project not found: ' + id);
  lib.projects[idx] = { ...lib.projects[idx], ...patch, updatedAt: new Date().toISOString() };
  saveLib(lib);
  return lib.projects[idx];
}

function archiveProject(id) { // recoverable delete
  const lib = loadLib();
  const idx = lib.projects.findIndex(p => p.id === id);
  if (idx === -1) throw new Error('project not found: ' + id);
  const [proj] = lib.projects.splice(idx, 1);
  proj.archivedAt = new Date().toISOString();
  lib.archived.push(proj);
  saveLib(lib);
  return proj;
}

function restoreProject(id) {
  const lib = loadLib();
  const idx = lib.archived.findIndex(p => p.id === id);
  if (idx === -1) throw new Error('archived project not found: ' + id);
  const [proj] = lib.archived.splice(idx, 1);
  delete proj.archivedAt;
  lib.projects.push(proj);
  saveLib(lib);
  return proj;
}

function listProjects() {
  const lib = loadLib();
  return lib;
}

/** Save a whole library object (used by endpoints that patch nested records). */
function savePublic(lib) {
  saveLib(lib);
}

function uniqueOutputPath(baseName, ext) {
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  let f = path.join(OUTPUT_DIR, `${baseName}${ext}`);
  let n = 2;
  while (fs.existsSync(f)) {
    f = path.join(OUTPUT_DIR, `${baseName} (${n})${ext}`);
    n++;
  }
  return f;
}

function addRenderRecord(projectId, rec) {
  const lib = loadLib();
  const idx = lib.projects.findIndex(p => p.id === projectId);
  if (idx === -1) return;
  lib.projects[idx].renders.push({ ...rec, at: new Date().toISOString() });
  lib.projects[idx].stage = 'done';
  lib.projects[idx].updatedAt = new Date().toISOString();
  saveLib(lib);
}

module.exports = {
  createProject, getProject, updateProject, archiveProject, restoreProject,
  listProjects, savePublic, uniqueOutputPath, addRenderRecord
};
