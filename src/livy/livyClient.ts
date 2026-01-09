import axios, { type AxiosInstance, type AxiosRequestConfig, type AxiosError } from 'axios';

export interface LivySessionConfig {
    driverMemory?: string;
    driverCores?: number;
    executorMemory?: string;
    executorCores?: number;
    numExecutors?: number;
    name?: string;
    conf?: { [key: string]: string };
}

export class LivyClient {
    private client: AxiosInstance;

    constructor(endpoint: string) {
        const config: AxiosRequestConfig = {
            baseURL: endpoint,
            headers: {
                'Content-Type': 'application/json',
                'X-Requested-By': 'admin',
                'User-Agent': 'vscode-jupyter-synapse'
            },
            timeout: 60000 // 60 second timeout
        };

        this.client = axios.create(config);
    }

    public setToken(token: string) {
        console.log('Setting auth token, length:', token.length);
        this.client.defaults.headers.common['Authorization'] = `Bearer ${token}`;
    }

    public async createSession(config: LivySessionConfig): Promise<any> {
        try {
            const payload = {
                kind: 'pyspark', // Default to pyspark for now
                ...config
            };
            console.log('Creating session with config:', JSON.stringify(payload, null, 2));
            const response = await this.client.post('/sessions', payload);
            console.log('Session created:', JSON.stringify(response.data, null, 2));
            return response.data;
        } catch (error) {
            throw new Error(`Failed to create session: ${this.axiosErrorMessage(error)}`);
        }
    }

    public async getSession(id: number): Promise<any> {
        try {
            const response = await this.client.get(`/sessions/${id}`);
            console.log(`Session ${id} state:`, response.data.state);
            return response.data;
        } catch (error) {
            throw new Error(`Failed to get session ${id}: ${this.axiosErrorMessage(error)}`);
        }
    }

    public async killSession(id: number): Promise<void> {
        try {
            await this.client.delete(`/sessions/${id}`);
        } catch (error) {
            console.error(`Failed to kill session ${id}: ${this.axiosErrorMessage(error)}`);
        }
    }

    public async submitStatement(sessionId: number, code: string): Promise<any> {
        try {
            // Try to clean up the code - remove trailing whitespace and ensure proper formatting
            const cleanCode = code.trim();
            
            // Include kind parameter for Azure Synapse compatibility
            const payload: any = { 
                code: cleanCode,
                kind: 'pyspark'
            };
            
            // Log the full request details
            console.log(`Submitting to /sessions/${sessionId}/statements`);
            console.log(`Payload:`, JSON.stringify(payload, null, 2));
            console.log(`Code length: ${cleanCode.length} characters`);
            console.log(`Code:`, cleanCode);
            console.log(`Authorization header set:`, !!this.client.defaults.headers.common['Authorization']);
            
            const response = await this.client.post(`/sessions/${sessionId}/statements`, payload);
            console.log(`Statement submitted successfully, response:`, JSON.stringify(response.data, null, 2));
            return response.data;
        } catch (error: unknown) {
            console.error(`Failed to submit statement - Full error:`, error);
            if (axios.isAxiosError(error)) {
                const axiosError = error as AxiosError;
                if (axiosError.response) {
                    console.error(`Response status: ${axiosError.response.status}`);
                    console.error(`Response data:`, JSON.stringify(axiosError.response.data, null, 2));
                    console.error(`Response headers:`, axiosError.response.headers);
                }
                if (axiosError.config) {
                    console.error(`Request URL:`, (axiosError.config.baseURL || '') + (axiosError.config.url || ''));
                    console.error(`Request headers:`, axiosError.config.headers);
                }
            }
            throw new Error(`Failed to submit statement: ${this.axiosErrorMessage(error)}`);
        }
    }

    public async getStatement(sessionId: number, statementId: number): Promise<any> {
        try {
            const response = await this.client.get(`/sessions/${sessionId}/statements/${statementId}`);
            return response.data;
        } catch (error) {
            throw new Error(`Failed to get statement status: ${this.axiosErrorMessage(error)}`);
        }
    }

    private axiosErrorMessage(error: unknown): string {
        if (axios.isAxiosError(error)) {
            const axiosError = error as AxiosError;
            if (axiosError.response) {
                return `${axiosError.response.status} ${axiosError.response.statusText} - ${JSON.stringify(axiosError.response.data)}`;
            }
            return axiosError.message;
        }
        if (error instanceof Error) {
            return error.message;
        }
        return String(error);
    }
}
