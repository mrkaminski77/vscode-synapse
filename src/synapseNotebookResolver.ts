import * as vscode from 'vscode';

interface SynapseNotebook {
    name: string;
    properties: {
        folder?: {
            name: string;
        };
        cells: Array<{
            cell_type: 'code' | 'markdown';
            source: string | string[];
        }>;
    };
}

export class SynapseNotebookResolver {
    /**
     * Finds a Synapse notebook by folder path and name
     * @param folderPath The folder path (e.g., "Archive" or "Archive/SubFolder")
     * @param notebookName The notebook name (without extension)
     * @param workspaceFolder The workspace folder to search in
     * @returns The notebook URI if found
     */
    public static async findNotebook(
        folderPath: string,
        notebookName: string,
        workspaceFolder: vscode.WorkspaceFolder
    ): Promise<vscode.Uri | undefined> {
        // Find all synapse notebook files in the workspace
        const pattern = new vscode.RelativePattern(
            workspaceFolder,
            '**/*.synapse-notebook'
        );
        
        const files = await vscode.workspace.findFiles(pattern);

        for (const fileUri of files) {
            try {
                const content = await vscode.workspace.fs.readFile(fileUri);
                const notebook: SynapseNotebook = JSON.parse(
                    Buffer.from(content).toString('utf8')
                );

                // Check if the name matches
                if (notebook.name !== notebookName) {
                    continue;
                }

                // Check if the folder matches
                const notebookFolder = notebook.properties?.folder?.name || '';
                
                // Normalize folder paths for comparison
                const normalizedNotebookFolder = notebookFolder.replace(/\\/g, '/');
                const normalizedSearchFolder = folderPath.replace(/\\/g, '/');

                if (normalizedNotebookFolder === normalizedSearchFolder) {
                    return fileUri;
                }
            } catch (error) {
                // Skip files that can't be parsed
                console.error(`Failed to parse ${fileUri.fsPath}:`, error);
            }
        }

        return undefined;
    }

    /**
     * Parses a %run magic command
     * @param code The cell code
     * @returns The folder path and notebook name, or undefined if not a %run command
     */
    public static parseRunCommand(code: string): { folder: string; notebook: string } | undefined {
        const trimmedCode = code.trim();
        
        // Check if it's a %run command
        const runMatch = trimmedCode.match(/^%run\s+["']?([^"'\n]+)["']?/i);
        if (!runMatch) {
            return undefined;
        }

        const notebookPath = runMatch[1].trim();
        
        // Split the path into folder and notebook name
        const parts = notebookPath.split('/');
        const notebookName = parts.pop() || '';
        const folder = parts.join('/');

        return { folder, notebook: notebookName };
    }

    /**
     * Loads and returns the code cells from a Synapse notebook
     * @param notebookUri The URI of the notebook to load
     * @returns Array of code cell contents
     */
    public static async getNotebookCodeCells(notebookUri: vscode.Uri): Promise<string[]> {
        try {
            const content = await vscode.workspace.fs.readFile(notebookUri);
            const notebook: SynapseNotebook = JSON.parse(
                Buffer.from(content).toString('utf8')
            );

            const codeCells: string[] = [];

            for (const cell of notebook.properties.cells) {
                if (cell.cell_type === 'code') {
                    const source = Array.isArray(cell.source)
                        ? cell.source.join('')
                        : cell.source || '';
                    
                    if (source.trim()) {
                        codeCells.push(source);
                    }
                }
            }

            return codeCells;
        } catch (error) {
            throw new Error(
                `Failed to load notebook ${notebookUri.fsPath}: ${
                    error instanceof Error ? error.message : String(error)
                }`
            );
        }
    }

    /**
     * Resolves a notebook path relative to the current notebook
     * @param currentNotebookUri The URI of the current notebook
     * @param relativePath The relative path from the %run command
     * @returns The folder path and notebook name
     */
    public static async resolveRelativePath(
        currentNotebookUri: vscode.Uri,
        relativePath: string
    ): Promise<{ folder: string; notebook: string }> {
        try {
            // Load current notebook to get its folder
            const content = await vscode.workspace.fs.readFile(currentNotebookUri);
            const notebook: SynapseNotebook = JSON.parse(
                Buffer.from(content).toString('utf8')
            );

            const currentFolder = notebook.properties?.folder?.name || '';
            
            // Parse the relative path
            const parts = relativePath.split('/');
            const notebookName = parts.pop() || '';
            const relativeFolderParts = parts;

            // Build the absolute folder path
            const currentFolderParts = currentFolder ? currentFolder.split('/') : [];
            
            for (const part of relativeFolderParts) {
                if (part === '..') {
                    currentFolderParts.pop();
                } else if (part !== '.') {
                    currentFolderParts.push(part);
                }
            }

            const resolvedFolder = currentFolderParts.join('/');

            return { folder: resolvedFolder, notebook: notebookName };
        } catch (error) {
            throw new Error(
                `Failed to resolve relative path: ${
                    error instanceof Error ? error.message : String(error)
                }`
            );
        }
    }
}
