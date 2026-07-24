# CI / CD Pipeline Documentation

This document describes the GitHub Actions CI/CD pipeline for the Hotel Harmony Hub project.

## Overview

The project includes an automated GitHub Actions workflow (`.github/workflows/ci.yml`) that validates code quality, builds the application, and runs tests on every push and pull request to `main` or `master` branches.

## Workflow File

Location: `.github/workflows/ci.yml`

## Workflow Triggers

The CI pipeline runs automatically when:

- **Push events**: Code is pushed to `main` or `master` branch
- **Pull request events**: A pull request is opened/updated targeting `main` or `master` branch

## Jobs

### 1. Frontend Build & Tests

**Name**: `frontend`  
**Runs on**: `ubuntu-latest` with Node.js 20.x

**Steps**:
1. Checkout repository
2. Setup Node.js 20.x with npm caching
3. Install frontend dependencies (`npm ci`)
4. Run frontend build (`npm run build`)
5. Run frontend tests (`npm test`)

**Purpose**: Ensures the React/TypeScript frontend builds successfully and all tests pass.

**Success Criteria**:
- No build errors
- All tests pass
- No TypeScript type errors
- All assets compiled correctly

### 2. Backend Install & Verification

**Name**: `backend`  
**Runs on**: `ubuntu-latest` with Node.js 20.x

**Steps**:
1. Checkout repository
2. Setup Node.js 20.x with npm caching
3. Install backend dependencies (`npm install`)
4. Run backend tests (`npm test`)
5. Validate JavaScript syntax for all backend files (`node --check`)

**Purpose**: Ensures the backend dependencies install correctly, tests pass, and code has valid JavaScript syntax.

**Success Criteria**:
- All backend dependencies install without errors
- All backend tests pass
- All `.js` files have valid syntax
- No runtime errors in code structure

## What Gets Tested

### Frontend
- Build output generation
- TypeScript compilation
- Test suite execution (via Vitest)
- Module bundling

### Backend
- Dependency compatibility
- Test suite execution
- JavaScript syntax validation across all `src/**/*.js` files
- No circular dependencies

## Status Checks

PR status checks require **all jobs to pass** before the PR can be merged:

- ✅ Frontend Build & Tests
- ✅ Backend Install & Verification

If any job fails, the PR shows as ❌ and must be fixed before merging.

## Performance

Expected run times (approximate):
- Frontend job: 2-3 minutes
- Backend job: 1-2 minutes
- **Total**: 3-5 minutes

Times may vary based on dependencies and GitHub Actions runner availability.

## Node Version

Both jobs use **Node.js 20.x**, which is an LTS (Long Term Support) version. To update the Node version, modify `.github/workflows/ci.yml`:

```yaml
strategy:
  matrix:
    node-version: [20.x]  # Change to desired version
```

## npm Caching

The workflow uses GitHub Actions' built-in `actions/setup-node@v5` caching to speed up dependency installation:

```yaml
- uses: actions/setup-node@v5
  with:
    node-version: ${{ matrix.node-version }}
    cache: 'npm'  # Caches node_modules
```

This significantly reduces CI time on subsequent runs.

## Local Testing

To test the same validations locally before pushing:

### Frontend
```bash
npm install
npm run build
npm test
```

### Backend
```bash
cd backend
npm install
npm test
node --check src/**/*.js
```

## Debugging CI Failures

If a CI job fails:

1. **Check the GitHub Actions logs**: Click the failed job in the PR's "Checks" tab
2. **Reproduce locally**: Run the same commands locally using the steps above
3. **Common issues**:
   - Missing dependencies: Run `npm install` again
   - Build errors: Check TypeScript compilation errors
   - Test failures: Review test output for specific assertion failures
   - Syntax errors: Run `node --check` on modified files

## Extending the Workflow

To add more checks (linting, code coverage, etc.):

1. Edit `.github/workflows/ci.yml`
2. Add new steps to existing jobs or create new jobs
3. Commit and push the workflow file
4. GitHub Actions automatically picks up the changes

Example: Adding ESLint

```yaml
- name: Run ESLint
  run: npm run lint
```

## Deployment Integration

This CI pipeline is foundational for deployment:
- Only allows merging of PRs that pass all checks
- Ensures code quality before production deployment
- Can be extended with deployment steps (CD) if needed

## Scheduled Runs

Currently, the workflow only runs on `push` and `pull_request` events. To add scheduled runs (e.g., daily builds), add a `schedule` trigger:

```yaml
on:
  push:
    branches:
      - main
      - master
  pull_request:
    branches:
      - main
      - master
  schedule:
    - cron: '0 2 * * *'  # Daily at 2 AM UTC
```

## References

- [GitHub Actions Documentation](https://docs.github.com/actions)
- [setup-node Action](https://github.com/actions/setup-node)
- [Vitest Testing Framework](https://vitest.dev/)
- [Jest Testing Framework](https://jestjs.io/)
