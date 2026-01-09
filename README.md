# Synapse Notebook Extension

A VS Code extension that provides support for Azure Synapse notebooks (.synapse-notebook files) and integration with Apache Livy for submitting Spark jobs.

## Features

- **Synapse Notebook Support**: Open, edit, and save Azure Synapse notebooks with their native `.synapse-notebook` format
- **Livy Session Management**: 
  - Automatically extracts Livy endpoint and configuration from notebook metadata
  - Creates Spark sessions using embedded sessionProperties
  - Tracks active sessions for reuse across notebooks
  - Azure AD authentication support
- **Cell Execution**: Execute Python, SQL, and Scala code cells using Livy sessions
- **Magic Commands**:
  - `%run` - Execute all code cells from another notebook in the current session
  - Supports folder-based notebook resolution matching Synapse behavior
- Preserves Synapse-specific metadata including:
  - Big Data Pool configuration
  - Session properties (driver/executor memory and cores)
  - Compute options
  - Folder organization

## Requirements

- Visual Studio Code 1.85.0 or higher
- Access to an Apache Livy server (for code execution)

## Extension Settings

This extension contributes the following:

### Notebook Type
* `synapse-notebook`: Custom notebook type for Azure Synapse notebooks

### Commands
* `my-extension.helloWorld`: Display a Hello World message
* `synapse-notebook.showSessions`: View and manage active Livy sessions

## Using Synapse Notebooks

### Opening and Editing

1. Open any `.synapse-notebook` file in VS Code
2. The extension will automatically recognize and parse the Synapse notebook format
3. Edit cells as you would in a standard notebook
4. Save the file - all Synapse-specific metadata will be preserved

### Executing Code

1. Open a Synapse notebook
2. Click on a code cell to execute
3. The extension will:
   - Extract the Livy endpoint from `metadata.a365ComputeOptions.endpoint`
   - Use session properties (memory, cores, executors) from `sessionProperties`
   - Prompt for Azure AD authentication
   - Create a new Livy session or reuse an existing one
4. View execution results inline in the notebook

### Using %run Magic Command

The `%run` magic command allows you to execute all code cells from another notebook in the current session:

```python
%run Archive/HelperNotebook
```

**How it works:**
1. Finds the notebook by matching the folder structure (`properties.folder.name`) and notebook name
2. Loads all code cells from the target notebook
3. Executes them sequentially in the current Livy session
4. Displays progress and results

**Path formats:**
- `%run Archive/NotebookName` - Absolute path from workspace root
- `%run NotebookName` - Notebook in the same folder
- `%run ../NotebookName` - Relative path using `..` for parent folder

### Session Management

- **Reuse Sessions**: When executing cells, you can choose to use an existing session or create a new one
- **View Active Sessions**: Run the command `Synapse: Show Active Livy Sessions` from the command palette
- **Kill Sessions**: Select a session and choose to kill it when no longer needed
- **Check Health**: Verify if a session is still active and responsive

### Session Configuration

Sessions are automatically configured from the notebook metadata:
```json
{
  "sessionProperties": {
    "driverMemory": "112g",
    "driverCores": 16,
    "executorMemory": "112g",
    "executorCores": 16,
    "numExecutors": 2,
    "conf": { ... }
  },
  "metadata": {
    "a365ComputeOptions": {
      "endpoint": "https://[workspace].dev.azuresynapse.net/livyApi/...",
      "auth": { "type": "AAD", "authResource": "https://dev.azuresynapse.net" }
    }
  }
}
```

## Running the Extension

1. Press `F5` to open a new window with your extension loaded
2. Open a `.synapse-notebook` file to test the notebook support
3. Run commands from the command palette by pressing (`Ctrl+Shift+P` or `Cmd+Shift+P` on Mac)

## Development

### Setup

```bash
npm install
npm run compile
```

### Watch mode

```bash
npm run watch
```

### Testing

```bash
npm run test
```

## Building

```bash
npm run compile
```

## Project Structure

- `src/extension.ts` - Main extension entry point with notebook serializer registration
- `src/synapseNotebookSerializer.ts` - Synapse notebook format serializer
- `src/synapseNotebookController.ts` - Notebook controller for executing cells via Livy
- `src/synapseNotebookResolver.ts` - Resolves %run commands and finds notebooks by folder structure
- `src/livySessionManager.ts` - Manages Livy session lifecycle and tracking
- `src/livy/livyClient.ts` - Apache Livy REST API client implementation
- `.vscode/launch.json` - Debug configuration
- `.vscode/tasks.json` - Build tasks

### Notebook Serialization
The extension implements a custom `NotebookSerializer` that:
1. **Deserializes** `.synapse-notebook` files by extracting cells from the `properties.cells` structure
2. Preserves Synapse-specific metadata (bigDataPool, sessionProperties, etc.) in the notebook metadata
3. **Serializes** back to the Synapse format when saving, maintaining all original properties

### Code Execution
The extension provides a `NotebookController` that:
1. **Extracts Configuration**: Reads Livy endpoint and session settings from notebook metadata
2. **Manages Sessions**: Creates and tracks Livy sessions, allowing reuse across notebooks
3. **Authenticates**: Uses Azure AD authentication when required
4. **Executes Code**: Submits code to Livy and polls for completion
6. **Handles %run Commands**: 
   - Parses `%run folder/notebook` syntax
   - Finds notebooks by matching folder structure in the JSON metadata
   - Executes all code cells from the target notebook in sequence
   - Continues execution even if individual cells fail
5. **Displays Results**: Renders output in various formats (text, HTML, JSON, errors) structure
2. Preserves Synapse-specific metadata (bigDataPool, sessionProperties, etc.) in the notebook metadata
3. **Serializes** back to the Synapse format when saving, maintaining all original properties

## License

MIT
