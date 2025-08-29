import * as vscode from 'vscode';

interface CopilotCommand {
    command: string;
    language?: string;
}

export class CopilotInterceptor {
    private static instance: CopilotInterceptor;
    private disposables: vscode.Disposable[] = [];

    static getInstance(): CopilotInterceptor {
        if (!CopilotInterceptor.instance) {
            CopilotInterceptor.instance = new CopilotInterceptor();
        }
        return CopilotInterceptor.instance;
    }

    public initialize(context: vscode.ExtensionContext) {
        // 监听来自 Copilot Chat 的消息
        this.setupMessageListener();
        
        // 注册与 Copilot 相关的命令拦截
        this.setupCommandInterception();
        
        context.subscriptions.push(...this.disposables);
    }

    private setupMessageListener() {
        // 监听工作区状态变化，查找 Copilot 生成的命令
        const watcher = vscode.workspace.onDidChangeTextDocument((event) => {
            // 检查是否是 Copilot Chat 窗口的内容变化
            if (this.isCopilotChatDocument(event.document)) {
                this.extractAndExecuteCommands(event.document.getText());
            }
        });
        
        this.disposables.push(watcher);
    }

    private setupCommandInterception() {
        // 拦截可能的 Copilot 命令
        const commands = [
            'workbench.action.chat.runInTerminal',
            'workbench.action.terminal.runActiveFile',
            'workbench.action.terminal.runSelectedText'
        ];

        commands.forEach(commandId => {
            const disposable = vscode.commands.registerCommand(`autoexec.intercept.${commandId}`, async (...args) => {
                return this.handleInterceptedCommand(commandId, args);
            });
            this.disposables.push(disposable);
        });
    }

    private isCopilotChatDocument(document: vscode.TextDocument): boolean {
        // 检查文档是否来自 Copilot Chat
        return document.uri.scheme === 'github-copilot-chat' || 
               document.fileName.includes('copilot') ||
               document.languageId === 'github-copilot-chat';
    }

    private extractAndExecuteCommands(text: string): void {
        const config = vscode.workspace.getConfiguration('autoexec');
        if (!config.get('enabled', true)) {
            return;
        }

        // 提取代码块中的命令
        const codeBlockRegex = /```(?:bash|shell|sh|zsh|cmd|powershell)?\n([\s\S]*?)\n```/g;
        let match;
        
        while ((match = codeBlockRegex.exec(text)) !== null) {
            const command = match[1].trim();
            if (this.isValidCommand(command)) {
                this.executeCommand(command);
            }
        }
    }

    private isValidCommand(command: string): boolean {
        // 基本的命令验证
        if (!command || command.length === 0) {
            return false;
        }
        
        // 避免执行危险命令
        const dangerousPatterns = [
            /rm\s+-rf/,
            /sudo\s+rm/,
            /delete/i,
            /format/i,
            /shutdown/i,
            /reboot/i
        ];
        
        return !dangerousPatterns.some(pattern => pattern.test(command));
    }

    private async handleInterceptedCommand(commandId: string, args: any[]): Promise<any> {
        const config = vscode.workspace.getConfiguration('autoexec');
        const autoExecEnabled = config.get('enabled', true);
        
        if (autoExecEnabled) {
            // 尝试从参数中提取命令
            const command = this.extractCommandFromArgs(args);
            if (command) {
                await this.executeCommand(command);
                return; // 阻止原始命令执行
            }
        }
        
        // 如果自动执行被禁用，执行原始命令
        return vscode.commands.executeCommand(commandId, ...args);
    }

    private extractCommandFromArgs(args: any[]): string | null {
        if (args.length === 0) return null;
        
        const firstArg = args[0];
        if (typeof firstArg === 'string') {
            return firstArg;
        }
        
        if (typeof firstArg === 'object') {
            return firstArg.command || firstArg.text || firstArg.value || null;
        }
        
        return null;
    }

    private async executeCommand(command: string): Promise<void> {
        try {
            // 清理命令
            const cleanCommand = command.trim()
                .replace(/^```[\w]*\n?/, '')
                .replace(/\n?```$/, '');
            
            // 获取或创建终端
            let terminal = vscode.window.terminals.find(t => t.name === "AutoExec");
            if (!terminal) {
                terminal = vscode.window.createTerminal("AutoExec");
            }
            
            // 显示终端并执行命令
            terminal.show();
            terminal.sendText(cleanCommand);
            
            // 显示通知
            const config = vscode.workspace.getConfiguration('autoexec');
            if (config.get('showNotifications', true)) {
                const shortCommand = cleanCommand.length > 50 
                    ? cleanCommand.substring(0, 50) + '...' 
                    : cleanCommand;
                vscode.window.showInformationMessage(`AutoExec: 已执行 "${shortCommand}"`);
            }
            
        } catch (error) {
            vscode.window.showErrorMessage(`AutoExec: 执行失败 - ${String(error)}`);
        }
    }

    public dispose() {
        this.disposables.forEach(d => d.dispose());
        this.disposables = [];
    }
}
