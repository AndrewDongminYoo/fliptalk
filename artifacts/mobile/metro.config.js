const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(__dirname);

// Ensure workspace packages (such as @workspace/api-client-react) share the
// mobile app's single React and TanStack Query instances at runtime.
const SINGLETON_PACKAGES = new Set(['react', '@tanstack/react-query']);
const mobileOrigin = path.join(__dirname, 'package.json');
const defaultResolveRequest = config.resolver.resolveRequest;

config.resolver.resolveRequest = (context, moduleName, platform) => {
  const isSingleton =
    SINGLETON_PACKAGES.has(moduleName) ||
    moduleName.startsWith('react/') ||
    moduleName.startsWith('@tanstack/react-query/');

  const nextContext = isSingleton
    ? { ...context, originModulePath: mobileOrigin }
    : context;

  if (defaultResolveRequest) {
    return defaultResolveRequest(nextContext, moduleName, platform);
  }
  return nextContext.resolveRequest(nextContext, moduleName, platform);
};

module.exports = config;
