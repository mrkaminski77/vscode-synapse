import * as vscode from 'vscode';
import { LivyClient, LivySessionConfig } from './livy/livyClient';

interface SessionInfo {
    id: number;
    client: LivyClient;
    state: string;
    endpoint: string;
    config: LivySessionConfig;
    notebookUri?: string;
}

export class LivySessionManager {
    private sessions: Map<number, SessionInfo> = new Map();
    private static instance: LivySessionManager;

    private constructor() {}

    public static getInstance(): LivySessionManager {
        if (!LivySessionManager.instance) {
            LivySessionManager.instance = new LivySessionManager();
        }
        return LivySessionManager.instance;
    }

    public async createSession(
        endpoint: string,
        config: LivySessionConfig,
        token?: string,
        notebookUri?: string
    ): Promise<SessionInfo> {
        return await vscode.window.withProgress(
            {
                location: vscode.ProgressLocation.Notification,
                title: 'Creating Livy Session',
                cancellable: false
            },
            async (progress) => {
                const client = new LivyClient(endpoint);
                
                if (token) {
                    client.setToken(token);
                }

                progress.report({ message: 'Submitting session request...' });
                
                try {
                    const session = await client.createSession(config);
                    
                    const sessionInfo: SessionInfo = {
                        id: session.id,
                        client,
                        state: session.state,
                        endpoint,
                        config,
                        notebookUri
                    };

                    this.sessions.set(session.id, sessionInfo);

                    progress.report({ message: `Session ${session.id} created, waiting for startup...` });

                    // Wait for session to be ready with progress updates
                    await this.waitForSessionReady(sessionInfo, progress);

                    vscode.window.showInformationMessage(
                        `Livy session ${session.id} is ready!`
                    );

                    return sessionInfo;
                } catch (error) {
                    vscode.window.showErrorMessage(
                        `Failed to create Livy session: ${error instanceof Error ? error.message : String(error)}`
                    );
                    throw error;
                }
            }
        );
    }

    private async waitForSessionReady(
        sessionInfo: SessionInfo,
        progress: vscode.Progress<{ message?: string; increment?: number }>,
        maxAttempts: number = 150 // 150 * 4 seconds = 10 minutes
    ): Promise<void> {
        const startTime = Date.now();
        
        for (let i = 0; i < maxAttempts; i++) {
            const session = await sessionInfo.client.getSession(sessionInfo.id);
            sessionInfo.state = session.state;

            const elapsedSeconds = Math.floor((Date.now() - startTime) / 1000);
            const minutes = Math.floor(elapsedSeconds / 60);
            const seconds = elapsedSeconds % 60;
            const timeStr = minutes > 0 ? `${minutes}m ${seconds}s` : `${seconds}s`;

            if (session.state === 'idle') {
                progress.report({ message: `Session ${sessionInfo.id} is ready! (${timeStr})` });
                return;
            } else if (session.state === 'error' || session.state === 'dead') {
                throw new Error(`Session entered ${session.state} state after ${timeStr}`);
            }

            // Update progress with current state
            progress.report({ 
                message: `Session ${sessionInfo.id} state: ${session.state} (${timeStr})` 
            });

            // Wait 4 seconds before checking again
            await new Promise(resolve => setTimeout(resolve, 4000));
        }

        const totalMinutes = Math.floor(maxAttempts * 4 / 60);
        throw new Error(`Session did not become ready within ${totalMinutes} minutes`);
    }

    public getSession(id: number): SessionInfo | undefined {
        return this.sessions.get(id);
    }

    public getAllSessions(): SessionInfo[] {
        return Array.from(this.sessions.values());
    }

    public getSessionsForNotebook(notebookUri: string): SessionInfo[] {
        return Array.from(this.sessions.values()).filter(
            session => session.notebookUri === notebookUri
        );
    }

    public async killSession(id: number): Promise<void> {
        const sessionInfo = this.sessions.get(id);
        if (sessionInfo) {
            try {
                await sessionInfo.client.killSession(id);
                this.sessions.delete(id);
                vscode.window.showInformationMessage(`Session ${id} terminated`);
            } catch (error) {
                vscode.window.showErrorMessage(
                    `Failed to kill session ${id}: ${error instanceof Error ? error.message : String(error)}`
                );
            }
        }
    }

    public async executeCode(
        sessionId: number,
        code: string
    ): Promise<any> {
        const sessionInfo = this.sessions.get(sessionId);
        if (!sessionInfo) {
            throw new Error(`Session ${sessionId} not found`);
        }

        // Submit the statement
        const statement = await sessionInfo.client.submitStatement(sessionId, code);
        
        // Poll for completion
        let result = await sessionInfo.client.getStatement(sessionId, statement.id);
        
        while (result.state === 'running' || result.state === 'waiting') {
            await new Promise(resolve => setTimeout(resolve, 500));
            result = await sessionInfo.client.getStatement(sessionId, statement.id);
        }

        return result;
    }

    public async checkSessionHealth(id: number): Promise<boolean> {
        const sessionInfo = this.sessions.get(id);
        if (!sessionInfo) {
            return false;
        }

        try {
            const session = await sessionInfo.client.getSession(id);
            sessionInfo.state = session.state;
            return session.state === 'idle' || session.state === 'busy';
        } catch (error) {
            return false;
        }
    }

    public async killAllSessions(): Promise<void> {
        const sessionIds = Array.from(this.sessions.keys());
        
        if (sessionIds.length === 0) {
            return;
        }

        console.log(`Killing ${sessionIds.length} active Livy session(s)...`);
        
        const killPromises = sessionIds.map(async (id) => {
            const sessionInfo = this.sessions.get(id);
            if (sessionInfo) {
                try {
                    await sessionInfo.client.killSession(id);
                    this.sessions.delete(id);
                    console.log(`Session ${id} terminated`);
                } catch (error) {
                    console.error(`Failed to kill session ${id}:`, error);
                }
            }
        });

        await Promise.all(killPromises);
    }
}
