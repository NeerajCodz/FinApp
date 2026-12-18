import { defineConfig } from 'eslint/config';
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import react from 'eslint-plugin-react';
import reactHooks from 'eslint-plugin-react-hooks';

const ERROR_OBJECT_NAME = /^(error|cause|err|dataError)$/i;
const SAFE_TRANSLATOR_NAMES = new Set([
  'describeSyncError',
  'errorText',
  'outboxErrorText',
  'syncErrorCode',
]);

function isDevGuardTest(node) {
  if (!node) return false;
  if (node.type === 'Identifier' && node.name === '__DEV__') return true;
  if (node.type === 'LogicalExpression' && node.operator === '&&') {
    return isDevGuardTest(node.left) || isDevGuardTest(node.right);
  }
  return false;
}

function isInsideDevGuard(node) {
  let current = node;
  while (current && current.parent) {
    const parent = current.parent;
    if (
      parent.type === 'ConditionalExpression' &&
      parent.consequent === current &&
      isDevGuardTest(parent.test)
    ) {
      return true;
    }
    if (
      parent.type === 'LogicalExpression' &&
      parent.operator === '&&' &&
      parent.right === current &&
      isDevGuardTest(parent.left)
    ) {
      return true;
    }
    if (
      parent.type === 'IfStatement' &&
      parent.consequent === current &&
      isDevGuardTest(parent.test)
    ) {
      return true;
    }
    current = parent;
  }
  return false;
}

function isStaticStringNode(node) {
  if (!node) return false;
  if (node.type === 'Literal' && typeof node.value === 'string') return true;
  if (node.type === 'TemplateLiteral' && node.expressions.length === 0) return true;
  if (node.type === 'ConditionalExpression') {
    return isStaticStringNode(node.consequent) && isStaticStringNode(node.alternate);
  }
  return false;
}

function isRawErrorMessageAccess(node) {
  if (!node) return false;
  if (node.type === 'ChainExpression') return isRawErrorMessageAccess(node.expression);
  if (
    node.type !== 'MemberExpression' ||
    node.computed ||
    node.property?.type !== 'Identifier' ||
    node.property.name !== 'message'
  ) {
    return false;
  }
  const obj = node.object?.type === 'ChainExpression' ? node.object.expression : node.object;
  if (!obj) return false;
  if (obj.type === 'Identifier') {
    return ERROR_OBJECT_NAME.test(obj.name) || /Error$/.test(obj.name);
  }
  if (
    obj.type === 'MemberExpression' &&
    !obj.computed &&
    obj.property?.type === 'Identifier' &&
    (obj.property.name === 'error' || /Error$/.test(obj.property.name))
  ) {
    return true;
  }
  return false;
}

function findRawErrorMessageNode(node) {
  if (!node || typeof node !== 'object') return null;
  if (isRawErrorMessageAccess(node)) return node;
  if (
    node.type === 'ArrowFunctionExpression' ||
    node.type === 'FunctionExpression' ||
    node.type === 'FunctionDeclaration'
  ) {
    return null;
  }
  if (
    node.type === 'CallExpression' &&
    node.callee?.type === 'Identifier' &&
    SAFE_TRANSLATOR_NAMES.has(node.callee.name)
  ) {
    return null;
  }
  if (node.type === 'LogicalExpression' && node.operator === '&&' && isDevGuardTest(node.left)) {
    return null;
  }
  if (node.type === 'ConditionalExpression') {
    if (isDevGuardTest(node.test)) {
      return findRawErrorMessageNode(node.alternate);
    }
    if (isStaticStringNode(node.consequent) && isStaticStringNode(node.alternate)) {
      return null;
    }
  }
  for (const key of Object.keys(node)) {
    if (
      key === 'parent' ||
      key === 'loc' ||
      key === 'range' ||
      key === 'tokens' ||
      key === 'comments'
    )
      continue;
    const value = node[key];
    if (Array.isArray(value)) {
      for (const item of value) {
        const hit = findRawErrorMessageNode(item);
        if (hit) return hit;
      }
    } else if (value && typeof value === 'object' && typeof value.type === 'string') {
      const hit = findRawErrorMessageNode(value);
      if (hit) return hit;
    }
  }
  return null;
}

const finappPlugin = {
  rules: {
    'no-raw-error-message': {
      meta: {
        type: 'problem',
        docs: {
          description:
            'Disallow passing raw error.message or cause.message directly into UI state setters, toast.error calls, or JSX.',
        },
        messages: {
          rawErrorMessage:
            'Do not pass raw error.message or cause.message directly to UI. Use describeSyncError(cause, fallback) from @finapp/ui/finance/sync-errors (or errorText(cause) in admin) instead.',
        },
      },
      create(context) {
        const check = (node) => {
          const hit = findRawErrorMessageNode(node);
          if (hit) context.report({ node: hit, messageId: 'rawErrorMessage' });
        };
        return {
          CallExpression(node) {
            const isStateSetter =
              node.callee.type === 'Identifier' && /^set[A-Z]/.test(node.callee.name);
            const isToastError =
              node.callee.type === 'MemberExpression' &&
              !node.callee.computed &&
              node.callee.object.type === 'Identifier' &&
              node.callee.object.name === 'toast' &&
              node.callee.property.type === 'Identifier' &&
              (node.callee.property.name === 'error' ||
                node.callee.property.name === 'warning' ||
                node.callee.property.name === 'message');
            if (!isStateSetter && !isToastError) return;
            for (const arg of node.arguments) check(arg);
          },
          JSXExpressionContainer(node) {
            if (isInsideDevGuard(node)) return;
            check(node.expression);
          },
        };
      },
    },
  },
};

const restrictedTouchImports = [
  'TouchableOpacity',
  'TouchableHighlight',
  'TouchableWithoutFeedback',
  'TouchableNativeFeedback',
];

export default defineConfig(
  {
    ignores: [
      '**/node_modules/**',
      '**/.expo/**',
      '**/.next/**',
      'apps/mobile/assets/**',
      'apps/mobile/dist/**',
      'apps/mobile/android/**',
      'convex/_generated/**',
      '**/*.config.js',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', ignoreRestSiblings: true },
      ],
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'react-native',
              importNames: [...restrictedTouchImports, 'Pressable'],
              message:
                "Import Pressable from '@finapp/ui/native' instead of legacy Touchable* components or stock react-native Pressable.",
            },
          ],
        },
      ],
    },
  },
  {
    // NativeWind-safe Pressable wrapper is the only file allowed to import stock Pressable from react-native.
    files: ['packages/ui/src/native/Pressable.tsx'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'react-native',
              importNames: restrictedTouchImports,
              message:
                "Import Pressable from '@finapp/ui/native' instead of legacy Touchable* components.",
            },
          ],
        },
      ],
    },
  },
  {
    // Generated asset manifests: React Native bundles static images only through require().
    files: ['packages/ui/src/avatar-assets.native.ts', 'packages/ui/src/avatar-assets.web.ts'],
    rules: {
      '@typescript-eslint/no-require-imports': 'off',
      '@typescript-eslint/triple-slash-reference': 'off',
    },
  },
  {
    // Crash-class rules: keyed lists in JSX.
    files: ['**/*.tsx'],
    plugins: { react },
    settings: { react: { version: '19.2' } },
    rules: {
      'react/jsx-key': ['error', { checkFragmentShorthand: true }],
    },
  },
  {
    // Crash-class rules: React hooks ordering and dependency completeness across TS and TSX.
    files: ['**/*.{ts,tsx}'],
    ignores: ['convex/**', 'packages/mcp/**', 'scripts/**'],
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',
    },
  },
  {
    // Guard against leaking raw backend error.message / cause.message into web, mobile, admin, or shared UI.
    files: [
      'apps/web/**/*.{ts,tsx}',
      'apps/mobile/**/*.{ts,tsx}',
      'apps/admin/**/*.{ts,tsx}',
      'packages/ui/src/**/*.{ts,tsx}',
    ],
    plugins: { finapp: finappPlugin },
    rules: {
      'finapp/no-raw-error-message': 'error',
    },
  },
);
