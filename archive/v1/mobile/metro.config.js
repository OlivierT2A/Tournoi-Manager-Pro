/**
 * Metro est configuré comme dans un monorepo : le back-end Convex et les règles
 * badminton vivent à la racine du dépôt (`../src`), et l'application mobile les
 * importe directement pour ne pas en garder une copie.
 *
 * `nodeModulesPaths` place les dépendances de `mobile/` avant celles de la
 * racine, pour que React Native utilise bien sa propre version de React.
 */
const { getDefaultConfig } = require("expo/metro-config");
const path = require("path");

const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, "..");

const config = getDefaultConfig(projectRoot);

config.watchFolders = [workspaceRoot];
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, "node_modules"),
  path.resolve(workspaceRoot, "node_modules"),
];
config.resolver.disableHierarchicalLookup = true;

module.exports = config;
