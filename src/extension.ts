import * as vscode from 'vscode';
import { SynapseNotebookSerializer } from './synapseNotebookSerializer';
import { SynapseNotebookController } from './synapseNotebookController';
import { LivySessionManager } from './livySessionManager';

export function activate(context: vscode.ExtensionContext) {
	console.log('Synapse Notebook extension is now active!');

	// Register the Synapse notebook serializer
	context.subscriptions.push(
		vscode.workspace.registerNotebookSerializer(
			'synapse-notebook',
			new SynapseNotebookSerializer()
		)
	);

	// Create and register the notebook controller
	const notebookController = new SynapseNotebookController();
	context.subscriptions.push(notebookController);

	const sessionManager = LivySessionManager.getInstance();

	// Kill all sessions when workspace folders change
	context.subscriptions.push(
		vscode.workspace.onDidChangeWorkspaceFolders(async (event) => {
			if (event.removed.length > 0) {
				console.log('Workspace folders changed, killing all Livy sessions...');
				await sessionManager.killAllSessions();
			}
		})
	);

	// Command to show active sessions
	context.subscriptions.push(
		vscode.commands.registerCommand('synapse-notebook.showSessions', async () => {
			const sessions = sessionManager.getAllSessions();
			
			if (sessions.length === 0) {
				vscode.window.showInformationMessage('No active Livy sessions');
				return;
			}

			const items = sessions.map(s => ({
				label: `Session ${s.id}`,
				description: `State: ${s.state}`,
				detail: s.endpoint,
				sessionId: s.id
			}));

			const selected = await vscode.window.showQuickPick(items, {
				placeHolder: 'Active Livy Sessions'
			});

			if (selected) {
				const action = await vscode.window.showQuickPick(
					['Kill Session', 'Check Health'],
					{ placeHolder: `Actions for Session ${selected.sessionId}` }
				);

				if (action === 'Kill Session') {
					await sessionManager.killSession(selected.sessionId);
				} else if (action === 'Check Health') {
					const isHealthy = await sessionManager.checkSessionHealth(selected.sessionId);
					vscode.window.showInformationMessage(
						`Session ${selected.sessionId} is ${isHealthy ? 'healthy' : 'unhealthy'}`
					);
				}
			}
		})
	);

	// Command to change/detach session for active notebook
	context.subscriptions.push(
		vscode.commands.registerCommand('synapse-notebook.changeSession', async () => {
			const activeNotebook = vscode.window.activeNotebookEditor?.notebook;
			
			if (!activeNotebook || activeNotebook.notebookType !== 'synapse-notebook') {
				vscode.window.showErrorMessage('No active Synapse notebook');
				return;
			}

			const notebookUri = activeNotebook.uri.toString();
			const currentSession = notebookController.getAttachedSession(notebookUri);

			if (currentSession !== undefined) {
				const confirm = await vscode.window.showWarningMessage(
					`Detach current session ${currentSession}?`,
					'Yes', 'No'
				);

				if (confirm === 'Yes') {
					notebookController.detachSession(notebookUri);
					vscode.window.showInformationMessage('Session detached. Next cell execution will prompt for session selection.');
				}
			} else {
				vscode.window.showInformationMessage('No session currently attached to this notebook.');
			}
		})
	);

	// Hello World command
	context.subscriptions.push(
		vscode.commands.registerCommand('my-extension.helloWorld', () => {
			vscode.window.showInformationMessage('Hello World from Synapse Extension!');
		})
	);
}

export async function deactivate() {
	console.log('Synapse Notebook extension is deactivating...');
	const sessionManager = LivySessionManager.getInstance();
	await sessionManager.killAllSessions();
	console.log('All Livy sessions have been terminated.');
}
