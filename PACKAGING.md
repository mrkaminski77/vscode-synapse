# VS Code Extension Packaging

## Prerequisites
- Node.js and npm installed
- All dependencies installed: `npm install`
- Code compiled: `npm run compile`

## Creating a VSIX Package

### 1. Update package.json
Before packaging, make sure to update:
- `publisher`: Your VS Code Marketplace publisher name (required)
- `repository`: Your git repository URL
- `version`: Current version number

### 2. Create the VSIX
Run one of these commands:

```bash
# Package to current directory
npm run package

# Package to dist folder
npm run vsce:package
```

This will create a `.vsix` file (e.g., `synapse-notebook-extension-0.0.1.vsix`)

### 3. Install the VSIX
Users can install the extension by:

**Option A - From VS Code UI:**
1. Open VS Code
2. Go to Extensions view (Ctrl+Shift+X)
3. Click "..." menu → "Install from VSIX..."
4. Select the `.vsix` file

**Option B - Command line:**
```bash
code --install-extension synapse-notebook-extension-0.0.1.vsix
```

## What Gets Packaged

The VSIX includes:
- ✅ All compiled JavaScript files from `out/` directory
- ✅ All runtime dependencies from `node_modules/` (axios)
- ✅ Extension manifest (`package.json`)
- ✅ Configuration files
- ❌ Source TypeScript files (excluded via `.vscodeignore`)
- ❌ Development dependencies

## Publishing to Marketplace (Optional)

To publish to the VS Code Marketplace:

1. Create a publisher account at https://marketplace.visualstudio.com/
2. Generate a Personal Access Token (PAT)
3. Login: `vsce login <publisher-name>`
4. Publish: `vsce publish`

## Troubleshooting

**Missing publisher error:**
- Update `publisher` field in `package.json`

**Package size too large:**
- Check `.vscodeignore` excludes unnecessary files
- Remove unused dependencies

**Extension doesn't work:**
- Verify `npm run compile` completes without errors
- Check that `main` field in package.json points to `./out/extension.js`
