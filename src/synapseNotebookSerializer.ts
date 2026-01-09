import * as vscode from 'vscode';

interface SynapseNotebook {
    name: string;
    properties: {
        folder?: {
            name: string;
        };
        nbformat: number;
        nbformat_minor: number;
        bigDataPool?: {
            referenceName: string;
            type: string;
        };
        sessionProperties?: {
            driverMemory?: string;
            driverCores?: number;
            executorMemory?: string;
            executorCores?: number;
            numExecutors?: number;
            runAsWorkspaceSystemIdentity?: boolean;
            conf?: { [key: string]: any };
        };
        metadata?: {
            saveOutput?: boolean;
            enableDebugMode?: boolean;
            language_info?: {
                name: string;
            };
            a365ComputeOptions?: any;
            sessionKeepAliveTimeout?: number;
            [key: string]: any;
        };
        cells: SynapseNotebookCell[];
    };
}

interface SynapseNotebookCell {
    cell_type: 'code' | 'markdown';
    source: string | string[];
    metadata?: { [key: string]: any };
    outputs?: any[];
}

export class SynapseNotebookSerializer implements vscode.NotebookSerializer {
    async deserializeNotebook(
        content: Uint8Array,
        _token: vscode.CancellationToken
    ): Promise<vscode.NotebookData> {
        const contentString = new TextDecoder().decode(content);

        let synapseNotebook: SynapseNotebook;
        try {
            synapseNotebook = JSON.parse(contentString);
        } catch (error) {
            console.error('Failed to parse Synapse notebook:', error);
            // Return empty notebook on parse error
            return new vscode.NotebookData([]);
        }

        // Extract cells from the properties
        const rawCells = synapseNotebook.properties?.cells || [];
        
        const cells = rawCells.map(cell => {
            const cellKind = cell.cell_type === 'code' 
                ? vscode.NotebookCellKind.Code 
                : vscode.NotebookCellKind.Markup;

            // Handle source as either string or array
            const source = Array.isArray(cell.source) 
                ? cell.source.join('') 
                : cell.source || '';

            // Determine language ID
            const languageId = cell.cell_type === 'code'
                ? synapseNotebook.properties?.metadata?.language_info?.name || 'python'
                : 'markdown';

            const cellData = new vscode.NotebookCellData(
                cellKind,
                source,
                languageId
            );

            // Preserve cell metadata
            if (cell.metadata) {
                cellData.metadata = cell.metadata;
            }

            // Convert outputs if present
            if (cell.outputs && cell.outputs.length > 0) {
                cellData.outputs = cell.outputs.map(output => {
                    const items: vscode.NotebookCellOutputItem[] = [];
                    
                    if (output.data) {
                        // Handle different output types
                        for (const [mimeType, data] of Object.entries(output.data)) {
                            const dataStr = Array.isArray(data) ? (data as string[]).join('') : String(data);
                            items.push(new vscode.NotebookCellOutputItem(
                                new TextEncoder().encode(dataStr),
                                mimeType
                            ));
                        }
                    } else if (output.text) {
                        // Handle text output
                        const text = Array.isArray(output.text) ? output.text.join('') : output.text;
                        items.push(vscode.NotebookCellOutputItem.text(text));
                    }

                    return new vscode.NotebookCellOutput(items, output.metadata);
                });
            }

            return cellData;
        });

        const notebookData = new vscode.NotebookData(cells);
        
        // Store Synapse-specific metadata at the notebook level
        notebookData.metadata = {
            synapse: {
                name: synapseNotebook.name,
                folder: synapseNotebook.properties?.folder,
                bigDataPool: synapseNotebook.properties?.bigDataPool,
                sessionProperties: synapseNotebook.properties?.sessionProperties,
                metadata: synapseNotebook.properties?.metadata
            }
        };

        return notebookData;
    }

    async serializeNotebook(
        data: vscode.NotebookData,
        _token: vscode.CancellationToken
    ): Promise<Uint8Array> {
        // Convert VS Code notebook cells back to Synapse format
        const cells: SynapseNotebookCell[] = data.cells.map(cell => {
            const synapseCell: SynapseNotebookCell = {
                cell_type: cell.kind === vscode.NotebookCellKind.Code ? 'code' : 'markdown',
                source: cell.value.split(/\r?\n/g).map(line => line + '\n')
            };

            // Preserve cell metadata
            if (cell.metadata) {
                synapseCell.metadata = cell.metadata;
            }

            // Convert outputs back if present
            if (cell.outputs && cell.outputs.length > 0) {
                synapseCell.outputs = cell.outputs.map(output => {
                    const outputData: any = {
                        data: {},
                        metadata: output.metadata || {}
                    };

                    for (const item of output.items) {
                        const text = new TextDecoder().decode(item.data);
                        outputData.data[item.mime] = text.split(/\r?\n/g);
                    }

                    return outputData;
                });
            }

            return synapseCell;
        });

        // Reconstruct Synapse notebook structure
        const synapseMetadata = data.metadata?.synapse || {};
        
        const synapseNotebook: SynapseNotebook = {
            name: synapseMetadata.name || 'Untitled',
            properties: {
                folder: synapseMetadata.folder,
                nbformat: 4,
                nbformat_minor: 2,
                bigDataPool: synapseMetadata.bigDataPool,
                sessionProperties: synapseMetadata.sessionProperties,
                metadata: synapseMetadata.metadata || {
                    saveOutput: true,
                    enableDebugMode: false,
                    language_info: {
                        name: 'python'
                    }
                },
                cells
            }
        };

        const content = JSON.stringify(synapseNotebook, null, '\t');
        return new TextEncoder().encode(content);
    }
}
