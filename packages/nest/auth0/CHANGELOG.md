## 12.0.0-dev.7 (2026-12-02)

### 🧱 Updated Dependencies

- Updated nest-utilities to 12.0.0-dev.7

## 12.0.0-dev.6 (2026-11-28)

### 🧱 Updated Dependencies

- Updated nest-utilities to 12.0.0-dev.6

## 12.0.0-dev.5 (2026-11-27)

### 🧱 Updated Dependencies

- Updated nest-utilities to 12.0.0-dev.5

## 12.0.0-dev.4 (2026-11-27)

### 🧱 Updated Dependencies

- Updated nest-utilities to 12.0.0-dev.4

## 12.0.0-dev.3 (2026-11-26)

### 🧱 Updated Dependencies

- Updated nest-utilities to 12.0.0-dev.3

## 12.0.0-dev.2 (2026-11-26)

### 🩹 Fixes

- **angular-open-api,n8n-nodes-cqrs,n8n-nodes-firecrawl,nest-auth0,plugin-angular,plugin-gpt,schematic-open-api,workspace-open-api:** align the dependency ranges with the workspace
- **plugin-library:** stop writing publishConfig.directory
- **nest:** ship generators.json and the generator schemas
- resolve peers from the workspace root
- **nest:** declare the dependencies the nest packages import

### 🧱 Updated Dependencies

- Updated nest-utilities to 12.0.0-dev.2

### ❤️ Thank You

- Merzough Münker

## 12.0.0-dev.1 (2026-11-23)

### 🧱 Updated Dependencies

- Updated nest-utilities to 12.0.0-dev.1

## 12.0.0-dev.0 (2026-11-22)

### 🧱 Updated Dependencies

- Updated nest-utilities to 12.0.0-dev.0

## 11.0.2 (2026-11-22)

### 🔥 Performance

- speed up index-export and jest transforms

### 🧱 Updated Dependencies

- Updated nest-utilities to 11.0.2

### ❤️ Thank You

- Claude Sonnet 5.5
- Merzough Münker

## 11.0.2-dev.1 (2026-11-22)

### 🔥 Performance

- speed up index-export and jest transforms

### 🧱 Updated Dependencies

- Updated nest-utilities to 11.0.2-dev.1

### ❤️ Thank You

- Claude Sonnet 5.5
- Merzough Münker

## 11.0.2-dev.0 (2026-11-20)

### 🧱 Updated Dependencies

- Updated nest-utilities to 11.0.2-dev.0

## 11.0.1 (2026-11-20)

This was a version bump only for nest-auth0 to align it with other projects, there were no code changes.

## 11.0.1-dev.0 (2026-06-19)

### 🩹 Fixes

- **release:** drop stale per-project release.version overrides
- **generators:** read package.json and node_modules from disk, not the virtual Tree
- **nest-auth0:** iterate defaults with Object.entries and fix username typo
- **generators:** match package name with .some() in init devDependency coercion

### ❤️ Thank You

- Merzough Münker

# Change Log

All notable changes to this project will be documented in this file.
See [Conventional Commits](https://conventionalcommits.org) for commit guidelines.

# [11.0.0](https://gitlab.com/rxap/packages/compare/@rxap/nest-auth0@11.0.0-dev.4...@rxap/nest-auth0@11.0.0) (2026-01-23)

**Note:** Version bump only for package @rxap/nest-auth0

# [11.0.0-dev.4](https://gitlab.com/rxap/packages/compare/@rxap/nest-auth0@11.0.0-dev.3...@rxap/nest-auth0@11.0.0-dev.4) (2025-08-27)

### Features

- **auth0:** add bypass functionality to Auth0 guard ([6187a89](https://gitlab.com/rxap/packages/commit/6187a89800991dfdca7c6a625f61b07fe4275508))

# [11.0.0-dev.3](https://gitlab.com/rxap/packages/compare/@rxap/nest-auth0@11.0.0-dev.2...@rxap/nest-auth0@11.0.0-dev.3) (2025-07-23)

### Bug Fixes

- **auth0:** reduce jwksRequestsPerMinute to 1 ([cc53342](https://gitlab.com/rxap/packages/commit/cc533428763bc66ca770568694a1534a8598fbb1))

# [11.0.0-dev.2](https://gitlab.com/rxap/packages/compare/@rxap/nest-auth0@11.0.0-dev.1...@rxap/nest-auth0@11.0.0-dev.2) (2025-05-19)

### Bug Fixes

- update package groups ([e533203](https://gitlab.com/rxap/packages/commit/e5332030cd4d1996d6e9b0dd99bfb66334571400))

# [11.0.0-dev.1](https://gitlab.com/rxap/packages/compare/@rxap/nest-auth0@10.1.0...@rxap/nest-auth0@11.0.0-dev.1) (2025-05-16)

**Note:** Version bump only for package @rxap/nest-auth0

# [10.1.0](https://gitlab.com/rxap/packages/compare/@rxap/nest-auth0@10.1.0-dev.4...@rxap/nest-auth0@10.1.0) (2025-05-16)

**Note:** Version bump only for package @rxap/nest-auth0

# [10.1.0-dev.4](https://gitlab.com/rxap/packages/compare/@rxap/nest-auth0@10.1.0-dev.3...@rxap/nest-auth0@10.1.0-dev.4) (2025-03-27)

### Bug Fixes

- export auth0 options token ([408dce2](https://gitlab.com/rxap/packages/commit/408dce21929006cacf8aef5e32af2517641df476))

# [10.1.0-dev.3](https://gitlab.com/rxap/packages/compare/@rxap/nest-auth0@10.1.0-dev.2...@rxap/nest-auth0@10.1.0-dev.3) (2025-03-27)

### Features

- **auth0:** add support for optional Auth0 disable feature ([a3cef89](https://gitlab.com/rxap/packages/commit/a3cef895c6acc348097fb0a3c8df97df48a7d5dd))

# [10.1.0-dev.2](https://gitlab.com/rxap/packages/compare/@rxap/nest-auth0@10.1.0-dev.1...@rxap/nest-auth0@10.1.0-dev.2) (2025-03-17)

### Features

- add management and authentication services ([b3acc35](https://gitlab.com/rxap/packages/commit/b3acc35117e77c6ac80b2b4d9e13d66c510ccda6))

# [10.1.0-dev.1](https://gitlab.com/rxap/packages/compare/@rxap/nest-auth0@10.1.0-dev.0...@rxap/nest-auth0@10.1.0-dev.1) (2025-03-14)

### Features

- **auth0:** replace jwt.strategy with auth0.guard for enhanced JWT validation ([3fe0564](https://gitlab.com/rxap/packages/commit/3fe0564722c09dc1735ca4921879d02e6d6839ec))

# [10.1.0-dev.0](https://gitlab.com/rxap/packages/compare/@rxap/nest-auth0@10.0.1...@rxap/nest-auth0@10.1.0-dev.0) (2025-03-12)

### Features

- **auth0:** enhance validation schema with default values support ([10cd7ce](https://gitlab.com/rxap/packages/commit/10cd7ce818e022bc46247f761ece006257b4c29a))

## [10.0.1](https://gitlab.com/rxap/packages/compare/@rxap/nest-auth0@10.0.1-dev.2...@rxap/nest-auth0@10.0.1) (2025-02-23)

**Note:** Version bump only for package @rxap/nest-auth0

## [10.0.1-dev.2](https://gitlab.com/rxap/packages/compare/@rxap/nest-auth0@10.0.1-dev.1...@rxap/nest-auth0@10.0.1-dev.2) (2025-02-23)

**Note:** Version bump only for package @rxap/nest-auth0

## [10.0.1-dev.1](https://gitlab.com/rxap/packages/compare/@rxap/nest-auth0@10.0.1-dev.0...@rxap/nest-auth0@10.0.1-dev.1) (2025-02-18)

**Note:** Version bump only for package @rxap/nest-auth0

## [10.0.1-dev.0](https://gitlab.com/rxap/packages/compare/@rxap/nest-auth0@10.0.0...@rxap/nest-auth0@10.0.1-dev.0) (2025-02-18)

**Note:** Version bump only for package @rxap/nest-auth0

# [10.0.0](https://gitlab.com/rxap/packages/compare/@rxap/nest-auth0@10.0.0-dev.4...@rxap/nest-auth0@10.0.0) (2025-02-13)

**Note:** Version bump only for package @rxap/nest-auth0

# [10.0.0-dev.4](https://gitlab.com/rxap/packages/compare/@rxap/nest-auth0@10.0.0-dev.3...@rxap/nest-auth0@10.0.0-dev.4) (2025-02-13)

**Note:** Version bump only for package @rxap/nest-auth0

# [10.0.0-dev.3](https://gitlab.com/rxap/packages/compare/@rxap/nest-auth0@10.0.0-dev.2...@rxap/nest-auth0@10.0.0-dev.3) (2025-02-10)

**Note:** Version bump only for package @rxap/nest-auth0

# [10.0.0-dev.2](https://gitlab.com/rxap/packages/compare/@rxap/nest-auth0@10.0.0-dev.1...@rxap/nest-auth0@10.0.0-dev.2) (2025-02-07)

**Note:** Version bump only for package @rxap/nest-auth0

# 10.0.0-dev.1 (2025-02-04)

**Note:** Version bump only for package @rxap/nest-auth0
