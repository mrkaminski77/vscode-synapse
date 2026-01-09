import * as vscode from 'vscode';
import { LivySessionManager } from './livySessionManager';
import { LivySessionConfig } from './livy/livyClient';
import { SynapseNotebookResolver } from './synapseNotebookResolver';

export class SynapseNotebookController {
    private controller: vscode.NotebookController;
    private sessionManager: LivySessionManager;
    private executionOrder = 0;
    private notebookSessions: Map<string, number> = new Map(); // Track attached session per notebook

    constructor() {
        this.sessionManager = LivySessionManager.getInstance();

        this.controller = vscode.notebooks.createNotebookController(
            'synapse-notebook-controller',
            'synapse-notebook',
            'Synapse Spark'
        );

        this.controller.supportedLanguages = ['python', 'sql', 'scala'];
        this.controller.supportsExecutionOrder = true;
        this.controller.description = 'Execute code using Azure Synapse Spark via Livy';
        this.controller.executeHandler = this.execute.bind(this);
    }

    private async execute(
        cells: vscode.NotebookCell[],
        notebook: vscode.NotebookDocument,
        _controller: vscode.NotebookController
    ): Promise<void> {
        for (const cell of cells) {
            await this.executeCell(cell, notebook);
        }
    }

    private async executeCell(
        cell: vscode.NotebookCell,
        notebook: vscode.NotebookDocument
    ): Promise<void> {
        const execution = this.controller.createNotebookCellExecution(cell);
        execution.executionOrder = ++this.executionOrder;
        execution.start(Date.now());

        try {
            // Get the code
            const code = cell.document.getText();

            // Check if this is a %run magic command
            const runCommand = SynapseNotebookResolver.parseRunCommand(code);
            
            if (runCommand) {
                await this.executeRunCommand(runCommand, notebook, execution, cell);
                return;
            }

            // Regular code execution
            await this.executeCodeInCell(code, notebook, execution);
        } catch (error) {
            execution.replaceOutput([
                new vscode.NotebookCellOutput([
                    vscode.NotebookCellOutputItem.error(
                        error instanceof Error ? error : new Error(String(error))
                    )
                ])
            ]);
            execution.end(false, Date.now());
        }
    }

    private async executeRunCommand(
        runCommand: { folder: string; notebook: string },
        notebook: vscode.NotebookDocument,
        execution: vscode.NotebookCellExecution,
        _cell: vscode.NotebookCell
    ): Promise<void> {
        try {
            // Resolve the notebook path
            let resolvedPath: { folder: string; notebook: string };
            
            if (runCommand.folder.startsWith('.') || runCommand.folder === '') {
                // Relative path
                resolvedPath = await SynapseNotebookResolver.resolveRelativePath(
                    notebook.uri,
                    runCommand.folder ? `${runCommand.folder}/${runCommand.notebook}` : runCommand.notebook
                );
            } else {
                // Absolute path
                resolvedPath = runCommand;
            }

            // Find the workspace folder
            const workspaceFolder = vscode.workspace.getWorkspaceFolder(notebook.uri);
            if (!workspaceFolder) {
                throw new Error('No workspace folder found');
            }

            // Find the target notebook
            const targetNotebookUri = await SynapseNotebookResolver.findNotebook(
                resolvedPath.folder,
                resolvedPath.notebook,
                workspaceFolder
            );

            if (!targetNotebookUri) {
                throw new Error(
                    `Notebook not found: ${resolvedPath.folder}/${resolvedPath.notebook}`
                );
            }

            // Load the code cells from the target notebook
            const codeCells = await SynapseNotebookResolver.getNotebookCodeCells(targetNotebookUri);

            if (codeCells.length === 0) {
                execution.replaceOutput([
                    new vscode.NotebookCellOutput([
                        vscode.NotebookCellOutputItem.text(
                            `No code cells found in ${resolvedPath.notebook}`
                        )
                    ])
                ]);
                execution.end(true, Date.now());
                return;
            }

            // Show progress
            const progressMessage = `Running ${resolvedPath.notebook} (${codeCells.length} cells)...`;
            execution.replaceOutput([
                new vscode.NotebookCellOutput([
                    vscode.NotebookCellOutputItem.text(progressMessage)
                ])
            ]);

            // Execute each code cell in order
            const outputs: string[] = [progressMessage];
            
            for (let i = 0; i < codeCells.length; i++) {
                const cellCode = codeCells[i];
                
                // Skip empty cells
                if (!cellCode.trim()) {
                    continue;
                }

                outputs.push(`\n[Cell ${i + 1}]`);

                try {
                    const result = await this.executeCellCode(cellCode, notebook);
                    
                    if (result.state === 'available' && result.output) {
                        if (result.output.status === 'ok') {
                            if (result.output.data?.['text/plain']) {
                                outputs.push(result.output.data['text/plain']);
                            }
                        } else if (result.output.status === 'error') {
                            const errorMsg = [
                                result.output.ename || 'Error',
                                result.output.evalue || '',
                                ...(result.output.traceback || [])
                            ].join('\n');
                            outputs.push(`ERROR: ${errorMsg}`);
                        }
                    }
                } catch (error) {
                    outputs.push(
                        `ERROR: ${error instanceof Error ? error.message : String(error)}`
                    );
                }
            }

            // Display final output
            execution.replaceOutput([
                new vscode.NotebookCellOutput([
                    vscode.NotebookCellOutputItem.text(outputs.join('\n'))
                ])
            ]);
            execution.end(true, Date.now());
        } catch (error) {
            execution.replaceOutput([
                new vscode.NotebookCellOutput([
                    vscode.NotebookCellOutputItem.error(
                        error instanceof Error ? error : new Error(String(error))
                    )
                ])
            ]);
            execution.end(false, Date.now());
        }
    }

    private async executeCellCode(
        code: string,
        notebook: vscode.NotebookDocument
    ): Promise<any> {
        const sessionId = await this.getOrCreateSession(notebook);
        
        if (!sessionId) {
            throw new Error('No active session');
        }

        return await this.sessionManager.executeCode(sessionId, code);
    }

    private async executeCodeInCell(
        code: string,
        notebook: vscode.NotebookDocument,
        execution: vscode.NotebookCellExecution
    ): Promise<void> {
        try {
            const sessionId = await this.getOrCreateSession(notebook);
            
            if (!sessionId) {
                execution.replaceOutput([
                    new vscode.NotebookCellOutput([
                        vscode.NotebookCellOutputItem.error(
                            new Error('No active session. Failed to create session.')
                        )
                    ])
                ]);
                execution.end(false, Date.now());
                return;
            }

            execution.clearOutput();
            
            const result = await this.sessionManager.executeCode(sessionId, code);

            if (result.state === 'available') {
                const outputs: vscode.NotebookCellOutput[] = [];

                if (result.output) {
                    if (result.output.status === 'ok') {
                        if (result.output.data) {
                            const outputItems: vscode.NotebookCellOutputItem[] = [];
                            
                            if (result.output.data['text/plain']) {
                                outputItems.push(
                                    vscode.NotebookCellOutputItem.text(
                                        result.output.data['text/plain']
                                    )
                                );
                            }
                            
                            if (result.output.data['text/html']) {
                                outputItems.push(
                                    new vscode.NotebookCellOutputItem(
                                        Buffer.from(result.output.data['text/html']),
                                        'text/html'
                                    )
                                );
                            }

                            if (result.output.data['application/json']) {
                                outputItems.push(
                                    vscode.NotebookCellOutputItem.json(
                                        result.output.data['application/json']
                                    )
                                );
                            }

                            if (outputItems.length > 0) {
                                outputs.push(new vscode.NotebookCellOutput(outputItems));
                            }
                        }
                    } else if (result.output.status === 'error') {
                        const errorMessage = [
                            result.output.ename || 'Error',
                            result.output.evalue || '',
                            ...(result.output.traceback || [])
                        ].join('\n');

                        outputs.push(
                            new vscode.NotebookCellOutput([
                                vscode.NotebookCellOutputItem.error(
                                    new Error(errorMessage)
                                )
                            ])
                        );
                    }
                }

                execution.replaceOutput(outputs);
                execution.end(result.output?.status === 'ok', Date.now());
            } else if (result.state === 'error') {
                execution.replaceOutput([
                    new vscode.NotebookCellOutput([
                        vscode.NotebookCellOutputItem.error(
                            new Error('Statement execution failed')
                        )
                    ])
                ]);
                execution.end(false, Date.now());
            } else {
                execution.replaceOutput([
                    new vscode.NotebookCellOutput([
                        vscode.NotebookCellOutputItem.text(`Unexpected state: ${result.state}`)
                    ])
                ]);
                execution.end(false, Date.now());
            }
        } catch (error) {
            execution.replaceOutput([
                new vscode.NotebookCellOutput([
                    vscode.NotebookCellOutputItem.error(
                        error instanceof Error ? error : new Error(String(error))
                    )
                ])
            ]);
            execution.end(false, Date.now());
        }
    }

    private async getOrCreateSession(notebook: vscode.NotebookDocument): Promise<number | undefined> {
        const notebookUri = notebook.uri.toString();

        // Check if this notebook already has an attached session
        const attachedSessionId = this.notebookSessions.get(notebookUri);
        if (attachedSessionId !== undefined) {
            // Verify the attached session is still healthy
            const isHealthy = await this.sessionManager.checkSessionHealth(attachedSessionId);
            if (isHealthy) {
                return attachedSessionId;
            } else {
                // Session is no longer healthy, remove it
                this.notebookSessions.delete(notebookUri);
                vscode.window.showWarningMessage(
                    `Session ${attachedSessionId} is no longer available. Please select a new session.`
                );
            }
        }

        // Check for existing sessions for this notebook (from sessionManager)
        const existingSessions = this.sessionManager.getSessionsForNotebook(notebookUri);
        
        for (const session of existingSessions) {
            const isHealthy = await this.sessionManager.checkSessionHealth(session.id);
            if (isHealthy) {
                // Attach this session to the notebook
                this.notebookSessions.set(notebookUri, session.id);
                return session.id;
            }
        }

        // No attached or existing session, check if there are any other sessions available
        const allSessions = this.sessionManager.getAllSessions();
        if (allSessions.length > 0) {
            const options = [
                { label: '$(add) Create New Session', value: 'new' },
                ...allSessions.map(s => ({
                    label: `$(debug-console) Use Session ${s.id} (${s.state})`,
                    description: s.endpoint,
                    value: s.id.toString()
                }))
            ];

            const selected = await vscode.window.showQuickPick(options, {
                placeHolder: 'Select a Livy session or create a new one'
            });

            if (!selected) {
                return undefined;
            }

            if (selected.value !== 'new') {
                const sessionId = parseInt(selected.value);
                // Attach the selected session to this notebook
                this.notebookSessions.set(notebookUri, sessionId);
                return sessionId;
            }
        }

        // Create a new session
        const sessionId = await this.createSessionFromNotebook(notebook);
        if (sessionId !== undefined) {
            // Attach the new session to this notebook
            this.notebookSessions.set(notebookUri, sessionId);
        }
        return sessionId;
    }

    private async createSessionFromNotebook(
        notebook: vscode.NotebookDocument
    ): Promise<number | undefined> {
        try {
            const synapseMetadata = notebook.metadata?.synapse;
            
            if (!synapseMetadata) {
                vscode.window.showErrorMessage('No Synapse metadata found in notebook');
                return undefined;
            }

            const computeOptions = synapseMetadata.metadata?.a365ComputeOptions;
            const sessionProps = synapseMetadata.sessionProperties;

            if (!computeOptions?.endpoint) {
                vscode.window.showErrorMessage('No Livy endpoint found in notebook metadata');
                return undefined;
            }

            const config: LivySessionConfig = {
                name: `VSCode-${synapseMetadata.name || 'Notebook'}`,
                driverMemory: sessionProps?.driverMemory,
                driverCores: sessionProps?.driverCores,
                executorMemory: sessionProps?.executorMemory,
                executorCores: sessionProps?.executorCores,
                numExecutors: sessionProps?.numExecutors,
                conf: sessionProps?.conf
            };

            const token = await this.getAuthToken(computeOptions);

            const sessionInfo = await this.sessionManager.createSession(
                computeOptions.endpoint,
                config,
                token,
                notebook.uri.toString()
            );

            return sessionInfo.id;
        } catch (error) {
            vscode.window.showErrorMessage(
                `Failed to create session: ${error instanceof Error ? error.message : String(error)}`
            );
            return undefined;
        }
    }

    private async getAuthToken(computeOptions: any): Promise<string | undefined> {
        if (computeOptions.auth?.type === 'AAD') {
            const authResource = computeOptions.auth.authResource || 'https://dev.azuresynapse.net';
            
            try {
                const session = await vscode.authentication.getSession('microsoft', [
                    `${authResource}/.default`
                ], { createIfNone: true });
                
                return session.accessToken;
            } catch (error) {
                vscode.window.showWarningMessage(
                    'Failed to get authentication token. Session may fail if authentication is required.'
                );
                return undefined;
            }
        }

        return undefined;
    }

    public dispose(): void {
        this.controller.dispose();
    }

    public getController(): vscode.NotebookController {
        return this.controller;
    }

    public detachSession(notebookUri: string): void {
        this.notebookSessions.delete(notebookUri);
    }

    public getAttachedSession(notebookUri: string): number | undefined {
        return this.notebookSessions.get(notebookUri);
    }
}
