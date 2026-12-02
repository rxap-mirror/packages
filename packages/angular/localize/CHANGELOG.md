## 22.0.0-dev.7 (2026-12-02)

### 🧱 Updated Dependencies

- Updated angular-config to 22.0.0-dev.7
- Updated angular-user to 22.0.0-dev.7

## 22.0.0-dev.6 (2026-11-28)

### 🩹 Fixes

- **rxap:** update package group

### 🧱 Updated Dependencies

- Updated angular-config to 22.0.0-dev.6
- Updated angular-user to 22.0.0-dev.6

### ❤️ Thank You

- RxAP Bot

## 22.0.0-dev.5 (2026-11-27)

### 🧱 Updated Dependencies

- Updated angular-config to 22.0.0-dev.5
- Updated angular-user to 22.0.0-dev.5

## 22.0.0-dev.4 (2026-11-27)

### 🧱 Updated Dependencies

- Updated angular-config to 22.0.0-dev.4
- Updated angular-user to 22.0.0-dev.4

## 22.0.0-dev.3 (2026-11-26)

### 🧱 Updated Dependencies

- Updated angular-config to 22.0.0-dev.3
- Updated angular-user to 22.0.0-dev.3

## 22.0.0-dev.2 (2026-11-26)

### 🩹 Fixes

- **plugin-library:** stop writing publishConfig.directory
- **angular:** ship the generators in the published packages
- resolve peers from the workspace root
- **angular:** declare the dependencies the angular packages import

### 🧱 Updated Dependencies

- Updated angular-config to 22.0.0-dev.2
- Updated angular-user to 22.0.0-dev.2

### ❤️ Thank You

- Merzough Münker

## 22.0.0-dev.1 (2026-11-23)

### 🚀 Features

- **angular:** run all angular packages zoneless

### 🧱 Updated Dependencies

- Updated angular-config to 22.0.0-dev.1
- Updated angular-user to 22.0.0-dev.1

### ❤️ Thank You

- Merzough Münker

## 22.0.0-dev.0 (2026-11-22)

### 🧱 Updated Dependencies

- Updated angular-config to 22.0.0-dev.0
- Updated angular-user to 22.0.0-dev.0

## 21.0.1 (2026-11-22)

### 🩹 Fixes

- **upgrade:** TestBed.get->inject (removed in angular) + dedupe rxjs to single version

### 🧱 Updated Dependencies

- Updated angular-config to 21.0.1
- Updated angular-user to 21.0.1

### ❤️ Thank You

- Merzough Münker

## 21.0.1-dev.1 (2026-11-22)

### 🧱 Updated Dependencies

- Updated angular-config to 21.0.1-dev.1
- Updated angular-user to 21.0.1-dev.1

## 21.0.1-dev.0 (2026-11-20)

### 🩹 Fixes

- **upgrade:** TestBed.get->inject (removed in angular) + dedupe rxjs to single version

### 🧱 Updated Dependencies

- Updated angular-config to 21.0.1-dev.0
- Updated angular-user to 21.0.1-dev.0

### ❤️ Thank You

- Merzough Münker

## 19.2.0 (2026-11-20)

This was a version bump only for angular-localize to align it with other projects, there were no code changes.

## 19.2.0-dev.3 (2026-06-19)

### 🚀 Features

- **localize:** export additional constants for reuse
- **localize:** centralize and reuse locale storage key constant
- **localize:** improve i18n handling and language selection logic
- **localize:** add i18n bootstrap hook for dynamic locale loading
- **localize:** add xliff support for dynamic translations
- add language utility services

### 🩹 Fixes

- **generators:** read package.json and node_modules from disk, not the virtual Tree
- **generators:** match package name with .some() in init devDependency coercion
- **localize:** add debug log for loaded locale translations
- **localize:** improve locale handling by normalizing region codes
- **localize:** ensure correct locale handling and reload consistency
- remove async
- add missing parameter
- remove console log
- support translation loading
- **localize:** validate XLIFF files before processing
- update package groups
- update package groups
- set the current language after the redirect is executed
- move language selector
- always show the selected language

### ❤️ Thank You

- Merzough Münker

# Change Log

All notable changes to this project will be documented in this file.
See [Conventional Commits](https://conventionalcommits.org) for commit guidelines.

# [19.2.0-dev.2](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@19.2.0-dev.1...@rxap/ngx-localize@19.2.0-dev.2) (2026-04-23)

### Bug Fixes

- **localize:** add debug log for loaded locale translations ([c6eb879](https://gitlab.com/rxap/packages/commit/c6eb87914290ed657dde7c9c15414f41879f9d15))

# [19.2.0-dev.1](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@19.2.0-dev.0...@rxap/ngx-localize@19.2.0-dev.1) (2026-04-23)

### Bug Fixes

- **localize:** improve locale handling by normalizing region codes ([270a18f](https://gitlab.com/rxap/packages/commit/270a18f8aae0dde2b246a5c05baf5ef120602012))

# [19.2.0-dev.0](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@19.1.1...@rxap/ngx-localize@19.2.0-dev.0) (2026-02-09)

### Features

- **localize:** centralize and reuse locale storage key constant ([34879e9](https://gitlab.com/rxap/packages/commit/34879e9ba4cbe7fd4ccc479c992f3e72a961fc01))
- **localize:** export additional constants for reuse ([5cc410d](https://gitlab.com/rxap/packages/commit/5cc410da04a3adb7ffb853fc141d6cbe396f5f58))

## [19.1.1](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@19.1.1-dev.4...@rxap/ngx-localize@19.1.1) (2026-01-23)

**Note:** Version bump only for package @rxap/ngx-localize

## [19.1.1-dev.4](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@19.1.1-dev.3...@rxap/ngx-localize@19.1.1-dev.4) (2025-12-08)

**Note:** Version bump only for package @rxap/ngx-localize

## [19.1.1-dev.3](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@19.1.1-dev.2...@rxap/ngx-localize@19.1.1-dev.3) (2025-08-29)

### Bug Fixes

- **localize:** ensure correct locale handling and reload consistency ([02b907d](https://gitlab.com/rxap/packages/commit/02b907d2c2a2e2a7afde908bbc75ef53e40d4815))

## [19.1.1-dev.2](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@19.1.1-dev.1...@rxap/ngx-localize@19.1.1-dev.2) (2025-05-16)

### Bug Fixes

- remove async ([7a82cbe](https://gitlab.com/rxap/packages/commit/7a82cbeb859455d82d0862a6a4152abd4ef43312))

## [19.1.1-dev.1](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@19.1.1-dev.0...@rxap/ngx-localize@19.1.1-dev.1) (2025-05-16)

### Bug Fixes

- add missing parameter ([efaf9c1](https://gitlab.com/rxap/packages/commit/efaf9c13b0d3333dff1e005f24bb08e94b79fb19))

## [19.1.1-dev.0](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@19.1.0...@rxap/ngx-localize@19.1.1-dev.0) (2025-05-16)

**Note:** Version bump only for package @rxap/ngx-localize

# [19.1.0](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@19.1.0-dev.8...@rxap/ngx-localize@19.1.0) (2025-05-16)

**Note:** Version bump only for package @rxap/ngx-localize

# [19.1.0-dev.8](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@19.1.0-dev.7...@rxap/ngx-localize@19.1.0-dev.8) (2025-05-15)

### Bug Fixes

- remove console log ([c51b279](https://gitlab.com/rxap/packages/commit/c51b2791abf3cd01d5cf5e642b0794304be0dfcd))

# [19.1.0-dev.7](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@19.1.0-dev.6...@rxap/ngx-localize@19.1.0-dev.7) (2025-05-15)

**Note:** Version bump only for package @rxap/ngx-localize

# [19.1.0-dev.6](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@19.1.0-dev.5...@rxap/ngx-localize@19.1.0-dev.6) (2025-05-15)

### Bug Fixes

- support translation loading ([eebdf58](https://gitlab.com/rxap/packages/commit/eebdf58381a9ca82a9fca9b9fd5cf664e82fc492))

# [19.1.0-dev.5](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@19.1.0-dev.4...@rxap/ngx-localize@19.1.0-dev.5) (2025-05-15)

### Bug Fixes

- support translation interpolation ([6908776](https://gitlab.com/rxap/packages/commit/69087764116316bcc9675ccc028b5134aee9ab52))

# [19.1.0-dev.4](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@19.1.0-dev.3...@rxap/ngx-localize@19.1.0-dev.4) (2025-05-15)

### Features

- **localize:** improve i18n handling and language selection logic ([3d36b58](https://gitlab.com/rxap/packages/commit/3d36b585518bd52beffb08fce2219c550f2090b0))

# [19.1.0-dev.3](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@19.1.0-dev.2...@rxap/ngx-localize@19.1.0-dev.3) (2025-03-12)

**Note:** Version bump only for package @rxap/ngx-localize

# [19.1.0-dev.2](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@19.1.0-dev.1...@rxap/ngx-localize@19.1.0-dev.2) (2025-03-10)

### Bug Fixes

- **localize:** validate XLIFF files before processing ([84750ab](https://gitlab.com/rxap/packages/commit/84750ab2fcf4d2305939dc573b5e7b18d07e0f3a))

# [19.1.0-dev.1](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@19.1.0-dev.0...@rxap/ngx-localize@19.1.0-dev.1) (2025-03-10)

### Features

- **localize:** add i18n bootstrap hook for dynamic locale loading ([22ab76c](https://gitlab.com/rxap/packages/commit/22ab76c57c7b86215b2075921124c3d6dff8e545))

# [19.1.0-dev.0](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@19.0.3...@rxap/ngx-localize@19.1.0-dev.0) (2025-03-10)

### Features

- **localize:** add xliff support for dynamic translations ([f6b4dda](https://gitlab.com/rxap/packages/commit/f6b4dda9e4a08817ac8b329f016ae15fed947529))

## [19.0.3](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@19.0.3-dev.0...@rxap/ngx-localize@19.0.3) (2025-03-07)

**Note:** Version bump only for package @rxap/ngx-localize

## [19.0.3-dev.0](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@19.0.2...@rxap/ngx-localize@19.0.3-dev.0) (2025-02-28)

**Note:** Version bump only for package @rxap/ngx-localize

## [19.0.2](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@19.0.2-dev.3...@rxap/ngx-localize@19.0.2) (2025-02-23)

**Note:** Version bump only for package @rxap/ngx-localize

## [19.0.2-dev.3](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@19.0.2-dev.2...@rxap/ngx-localize@19.0.2-dev.3) (2025-02-23)

**Note:** Version bump only for package @rxap/ngx-localize

## [19.0.2-dev.2](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@19.0.2-dev.1...@rxap/ngx-localize@19.0.2-dev.2) (2025-02-23)

**Note:** Version bump only for package @rxap/ngx-localize

## [19.0.2-dev.1](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@19.0.2-dev.0...@rxap/ngx-localize@19.0.2-dev.1) (2025-02-18)

### Bug Fixes

- update package groups ([4afd316](https://gitlab.com/rxap/packages/commit/4afd316e33c6edab0e500d7ddc572ae8e48f8c34))

## [19.0.2-dev.0](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@19.0.1...@rxap/ngx-localize@19.0.2-dev.0) (2025-02-18)

**Note:** Version bump only for package @rxap/ngx-localize

## [19.0.1](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@19.0.1-dev.6...@rxap/ngx-localize@19.0.1) (2025-02-13)

**Note:** Version bump only for package @rxap/ngx-localize

## [19.0.1-dev.6](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@19.0.1-dev.5...@rxap/ngx-localize@19.0.1-dev.6) (2025-02-13)

### Bug Fixes

- update package groups ([21378b7](https://gitlab.com/rxap/packages/commit/21378b776550fac07c12e59e98c1466e80ea1232))

## [19.0.1-dev.5](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@19.0.1-dev.4...@rxap/ngx-localize@19.0.1-dev.5) (2025-02-13)

**Note:** Version bump only for package @rxap/ngx-localize

## [19.0.1-dev.4](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@19.0.1-dev.3...@rxap/ngx-localize@19.0.1-dev.4) (2025-02-10)

**Note:** Version bump only for package @rxap/ngx-localize

## [19.0.1-dev.3](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@19.0.1-dev.2...@rxap/ngx-localize@19.0.1-dev.3) (2025-02-07)

**Note:** Version bump only for package @rxap/ngx-localize

## [19.0.1-dev.2](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@19.0.1-dev.1...@rxap/ngx-localize@19.0.1-dev.2) (2025-01-28)

**Note:** Version bump only for package @rxap/ngx-localize

## [19.0.1-dev.1](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@19.0.1-dev.0...@rxap/ngx-localize@19.0.1-dev.1) (2025-01-22)

**Note:** Version bump only for package @rxap/ngx-localize

## [19.0.1-dev.0](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@19.0.0...@rxap/ngx-localize@19.0.1-dev.0) (2025-01-08)

**Note:** Version bump only for package @rxap/ngx-localize

# [19.0.0](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@19.0.0-dev.2...@rxap/ngx-localize@19.0.0) (2025-01-08)

**Note:** Version bump only for package @rxap/ngx-localize

# [19.0.0-dev.2](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@19.0.0-dev.1...@rxap/ngx-localize@19.0.0-dev.2) (2025-01-03)

**Note:** Version bump only for package @rxap/ngx-localize

# [19.0.0-dev.1](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@18.0.8-dev.0...@rxap/ngx-localize@19.0.0-dev.1) (2024-12-11)

**Note:** Version bump only for package @rxap/ngx-localize

## [18.0.8-dev.0](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@18.0.7...@rxap/ngx-localize@18.0.8-dev.0) (2024-12-10)

**Note:** Version bump only for package @rxap/ngx-localize

## [18.0.7](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@18.0.7-dev.0...@rxap/ngx-localize@18.0.7) (2024-10-28)

**Note:** Version bump only for package @rxap/ngx-localize

## [18.0.7-dev.0](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@18.0.6...@rxap/ngx-localize@18.0.7-dev.0) (2024-10-04)

**Note:** Version bump only for package @rxap/ngx-localize

## [18.0.6](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@18.0.6-dev.0...@rxap/ngx-localize@18.0.6) (2024-08-22)

**Note:** Version bump only for package @rxap/ngx-localize

## [18.0.6-dev.0](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@18.0.5...@rxap/ngx-localize@18.0.6-dev.0) (2024-08-22)

**Note:** Version bump only for package @rxap/ngx-localize

## [18.0.5](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@18.0.5-dev.1...@rxap/ngx-localize@18.0.5) (2024-07-30)

**Note:** Version bump only for package @rxap/ngx-localize

## [18.0.5-dev.1](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@18.0.5-dev.0...@rxap/ngx-localize@18.0.5-dev.1) (2024-07-25)

**Note:** Version bump only for package @rxap/ngx-localize

## [18.0.5-dev.0](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@18.0.4...@rxap/ngx-localize@18.0.5-dev.0) (2024-07-09)

**Note:** Version bump only for package @rxap/ngx-localize

## [18.0.4](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@18.0.4-dev.0...@rxap/ngx-localize@18.0.4) (2024-06-30)

**Note:** Version bump only for package @rxap/ngx-localize

## [18.0.4-dev.0](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@18.0.3...@rxap/ngx-localize@18.0.4-dev.0) (2024-06-30)

**Note:** Version bump only for package @rxap/ngx-localize

## [18.0.3](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@18.0.3-dev.3...@rxap/ngx-localize@18.0.3) (2024-06-28)

**Note:** Version bump only for package @rxap/ngx-localize

## [18.0.3-dev.3](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@18.0.3-dev.2...@rxap/ngx-localize@18.0.3-dev.3) (2024-06-27)

### Bug Fixes

- set the current language after the redirect is executed ([56b9caa](https://gitlab.com/rxap/packages/commit/56b9caa1004b5fc35dc985584399142a57f1f125))

## [18.0.3-dev.2](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@18.0.3-dev.1...@rxap/ngx-localize@18.0.3-dev.2) (2024-06-24)

### Bug Fixes

- move language selector ([8cfbe0d](https://gitlab.com/rxap/packages/commit/8cfbe0ddc8417caa955dbe22dd5e85976149de51))

## [18.0.3-dev.1](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@18.0.3-dev.0...@rxap/ngx-localize@18.0.3-dev.1) (2024-06-21)

**Note:** Version bump only for package @rxap/ngx-localize

## [18.0.3-dev.0](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@18.0.2...@rxap/ngx-localize@18.0.3-dev.0) (2024-06-20)

**Note:** Version bump only for package @rxap/ngx-localize

## [18.0.2](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@18.0.2-dev.2...@rxap/ngx-localize@18.0.2) (2024-06-18)

**Note:** Version bump only for package @rxap/ngx-localize

## [18.0.2-dev.2](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@18.0.2-dev.1...@rxap/ngx-localize@18.0.2-dev.2) (2024-06-17)

**Note:** Version bump only for package @rxap/ngx-localize

## [18.0.2-dev.1](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@18.0.2-dev.0...@rxap/ngx-localize@18.0.2-dev.1) (2024-06-17)

**Note:** Version bump only for package @rxap/ngx-localize

## [18.0.2-dev.0](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@18.0.1...@rxap/ngx-localize@18.0.2-dev.0) (2024-06-05)

**Note:** Version bump only for package @rxap/ngx-localize

## [18.0.1](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@18.0.1-dev.0...@rxap/ngx-localize@18.0.1) (2024-05-30)

**Note:** Version bump only for package @rxap/ngx-localize

## [18.0.1-dev.0](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@17.0.1...@rxap/ngx-localize@18.0.1-dev.0) (2024-05-30)

**Note:** Version bump only for package @rxap/ngx-localize

## [17.0.1](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@17.0.1...@rxap/ngx-localize@17.0.1) (2024-05-29)

**Note:** Version bump only for package @rxap/ngx-localize

## [17.0.1-dev.0](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@17.0.1...@rxap/ngx-localize@17.0.1-dev.0) (2024-05-29)

**Note:** Version bump only for package @rxap/ngx-localize

## [17.0.1](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@17.0.1-dev.0...@rxap/ngx-localize@17.0.1) (2024-05-29)

**Note:** Version bump only for package @rxap/ngx-localize

## [17.0.1-dev.0](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@16.1.3...@rxap/ngx-localize@17.0.1-dev.0) (2024-05-29)

**Note:** Version bump only for package @rxap/ngx-localize

## [16.1.3](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@16.1.3-dev.0...@rxap/ngx-localize@16.1.3) (2024-05-28)

**Note:** Version bump only for package @rxap/ngx-localize

## [16.1.3-dev.0](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@16.1.2...@rxap/ngx-localize@16.1.3-dev.0) (2024-05-28)

**Note:** Version bump only for package @rxap/ngx-localize

## [16.1.2](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@16.1.2-dev.0...@rxap/ngx-localize@16.1.2) (2024-05-27)

**Note:** Version bump only for package @rxap/ngx-localize

## [16.1.2-dev.0](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@16.1.1...@rxap/ngx-localize@16.1.2-dev.0) (2024-05-27)

**Note:** Version bump only for package @rxap/ngx-localize

## [16.1.1](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@16.1.1-dev.1...@rxap/ngx-localize@16.1.1) (2024-04-17)

**Note:** Version bump only for package @rxap/ngx-localize

## [16.1.1-dev.1](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@16.1.1-dev.0...@rxap/ngx-localize@16.1.1-dev.1) (2024-04-09)

**Note:** Version bump only for package @rxap/ngx-localize

## [16.1.1-dev.0](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@16.1.0...@rxap/ngx-localize@16.1.1-dev.0) (2024-03-05)

**Note:** Version bump only for package @rxap/ngx-localize

# [16.1.0](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@16.1.0-dev.4...@rxap/ngx-localize@16.1.0) (2024-02-07)

**Note:** Version bump only for package @rxap/ngx-localize

# [16.1.0-dev.4](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@16.1.0-dev.3...@rxap/ngx-localize@16.1.0-dev.4) (2023-11-23)

### Bug Fixes

- always show the selected language ([78d02b7](https://gitlab.com/rxap/packages/commit/78d02b7c9918104e9cdf750b7d29a04e60a68187))

# [16.1.0-dev.3](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@16.1.0-dev.2...@rxap/ngx-localize@16.1.0-dev.3) (2023-10-30)

**Note:** Version bump only for package @rxap/ngx-localize

# [16.1.0-dev.2](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@16.1.0-dev.2...@rxap/ngx-localize@16.1.0-dev.2) (2023-10-11)

**Note:** Version bump only for package @rxap/ngx-localize

# 16.1.0-dev.2 (2023-10-11)

### Features

- add language utility services ([4c248be](https://gitlab.com/rxap/packages/commit/4c248be9cf00e8e96c859ffa86bff2bd19d4c9f6))

# [16.1.0-dev.1](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@16.1.0-dev.0...@rxap/ngx-localize@16.1.0-dev.1) (2023-09-27)

**Note:** Version bump only for package @rxap/ngx-localize

# [16.1.0-dev.0](https://gitlab.com/rxap/packages/compare/@rxap/ngx-localize@16.0.1-dev.0...@rxap/ngx-localize@16.1.0-dev.0) (2023-09-19)

### Features

- add language utility services ([96e6785](https://gitlab.com/rxap/packages/commit/96e67855bfcb27f274393526d1ab81f6d7c2f24a))

## 16.0.1-dev.0 (2023-09-18)

**Note:** Version bump only for package @rxap/ngx-localize
