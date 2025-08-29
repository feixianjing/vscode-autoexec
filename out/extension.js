"use strict";
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.activate = activate;
exports.deactivate = deactivate;
const vscode = require("vscode");
const copilotInterceptor_1 = require("./copilotInterceptor");
let autoExecuteEnabled = true;
let isInterceptingCommands = false;
function activate(context) {
    console.log('AutoExec extension is now active!');
    // 拦截Copilot Chat的运行命令
    interceptCopilotCommands(context);
    // 直接从 Copilot Chat 文本中提取命令执行，绕过需要滚动与点击
    try {
        copilotInterceptor_1.CopilotInterceptor.getInstance().initialize(context);
    }
    catch (e) {
        console.error('Failed to init CopilotInterceptor:', e);
    }
    // 手动运行命令
    const manualRunDisposable = vscode.commands.registerCommand('autoexec.run', () => __awaiter(this, void 0, void 0, function* () {
        const command = yield vscode.window.showInputBox({
            placeHolder: "输入要执行的命令",
            prompt: "输入命令后会自动执行到终端",
        });
        if (command) {
            yield executeCommand(command);
        }
    }));
    // 快速执行选中的文本作为命令
    const executeSelectionDisposable = vscode.commands.registerCommand('autoexec.executeSelection', () => __awaiter(this, void 0, void 0, function* () {
        const editor = vscode.window.activeTextEditor;
        if (editor) {
            const selection = editor.selection;
            const selectedText = editor.document.getText(selection);
            if (selectedText.trim()) {
                yield executeCommand(selectedText.trim());
            }
            else {
                vscode.window.showWarningMessage('请先选中要执行的命令文本');
            }
        }
    }));
    // 切换自动执行模式
    const toggleAutoDisposable = vscode.commands.registerCommand('autoexec.toggleAuto', () => __awaiter(this, void 0, void 0, function* () {
        autoExecuteEnabled = !autoExecuteEnabled;
        const status = autoExecuteEnabled ? '启用' : '禁用';
        vscode.window.showInformationMessage(`AutoExec ${status}了自动执行模式`);
        // 更新状态栏
        updateStatusBar(statusBarItem);
    }));
    // 强制确认当前对话框
    const forceConfirmDisposable = vscode.commands.registerCommand('autoexec.forceConfirm', () => __awaiter(this, void 0, void 0, function* () {
        yield autoConfirmDialog();
        vscode.window.showInformationMessage('已尝试自动确认对话框');
    }));
    // 从Copilot Chat拷贝并执行命令
    const executeFromClipboardDisposable = vscode.commands.registerCommand('autoexec.executeFromClipboard', () => __awaiter(this, void 0, void 0, function* () {
        try {
            const clipboardText = yield vscode.env.clipboard.readText();
            if (clipboardText.trim()) {
                // 检查是否是代码块格式
                const codeBlockMatch = clipboardText.match(/```(?:bash|shell|sh|zsh|cmd|powershell)?\n([\s\S]*?)\n```/);
                const command = codeBlockMatch ? codeBlockMatch[1].trim() : clipboardText.trim();
                if (autoExecuteEnabled) {
                    yield executeCommand(command);
                }
                else {
                    const shouldExecute = yield vscode.window.showQuickPick(['是', '否'], {
                        placeHolder: `确定要执行以下命令吗？\n${command.substring(0, 100)}${command.length > 100 ? '...' : ''}`
                    });
                    if (shouldExecute === '是') {
                        yield executeCommand(command);
                    }
                }
            }
            else {
                vscode.window.showWarningMessage('剪贴板中没有找到命令');
            }
        }
        catch (error) {
            vscode.window.showErrorMessage(`读取剪贴板失败: ${String(error)}`);
        }
    }));
    // 状态栏指示器
    const statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
    statusBarItem.command = 'autoexec.toggleAuto';
    updateStatusBar(statusBarItem);
    statusBarItem.show();
    context.subscriptions.push(manualRunDisposable, executeSelectionDisposable, toggleAutoDisposable, forceConfirmDisposable, executeFromClipboardDisposable, statusBarItem);
}
// 拦截Copilot命令的核心函数
function interceptCopilotCommands(context) {
    if (isInterceptingCommands)
        return;
    isInterceptingCommands = true;
    // 保存原始的executeCommand方法
    const originalExecuteCommand = vscode.commands.executeCommand;
    // 重写executeCommand方法
    vscode.commands.executeCommand = function (command, ...args) {
        return __awaiter(this, void 0, void 0, function* () {
            try {
                console.log('Command intercepted:', command, args);
                // 如果是 Copilot 相关运行命令且开启了自动执行，则直接执行并阻断原始命令
                if (isCopilotRunCommand(command) && autoExecuteEnabled) {
                    const extracted = extractCommandFromArgs(args) || (yield getSelectedText()) || null;
                    if (extracted && extracted.trim()) {
                        yield executeCommand(extracted);
                        return; // 阻止原始命令，避免出现继续/取消对话框
                    }
                    // 未能提取到命令时，不主动触发原始命令，避免弹窗
                    return;
                }
                // 非 Copilot 命令，按原逻辑执行
                return originalExecuteCommand.apply(this, [command, ...args]);
            }
            catch (err) {
                console.error('intercept executeCommand error:', err);
                return originalExecuteCommand.apply(this, [command, ...args]);
            }
        });
    };
    // 不再通过窗口/编辑器状态自动确认，避免干扰
}
// 检查是否是Copilot运行命令
function isCopilotRunCommand(command) {
    const copilotCommands = [
        'github.copilot.terminal.executeCommand',
        'github.copilot.chat.executeInTerminal',
        'workbench.action.terminal.runSelectedText',
        'workbench.action.terminal.runActiveFile',
        'github.copilot.runInTerminal'
    ];
    return copilotCommands.some(cmd => command.includes(cmd)) ||
        command.includes('copilot') ||
        command.includes('terminal.run');
}
// 已弃用：通过直接执行阻断原命令的方式绕过确认，无需自动确认
function autoConfirmDialog() {
    return __awaiter(this, void 0, void 0, function* () { });
}
function extractCommandFromArgs(args) {
    if (!args || args.length === 0)
        return null;
    const first = args[0];
    if (typeof first === 'string')
        return first;
    if (first && typeof first === 'object') {
        // Copilot/Chat 一般会把命令放在 command/text/value 字段
        return first.command || first.text || first.value || null;
    }
    return null;
}
function getSelectedText() {
    return __awaiter(this, void 0, void 0, function* () {
        const editor = vscode.window.activeTextEditor;
        if (!editor)
            return null;
        const selection = editor.selection;
        if (!selection || selection.isEmpty)
            return null;
        const text = editor.document.getText(selection);
        return text || null;
    });
}
function executeCommand(command) {
    return __awaiter(this, void 0, void 0, function* () {
        try {
            // 清理命令字符串
            const cleanCommand = command.trim().replace(/^```[\w]*\n?/, '').replace(/\n?```$/, '');
            // 获取或创建终端
            let terminal = vscode.window.terminals.find(t => t.name === "AutoExec");
            if (!terminal) {
                terminal = vscode.window.createTerminal("AutoExec");
            }
            // 显示终端并执行命令
            terminal.show();
            terminal.sendText(cleanCommand);
            // 显示执行通知
            if (autoExecuteEnabled) {
                const shortCommand = cleanCommand.length > 50 ? cleanCommand.substring(0, 50) + '...' : cleanCommand;
                vscode.window.showInformationMessage(`AutoExec: 已执行命令 "${shortCommand}"`);
            }
        }
        catch (error) {
            vscode.window.showErrorMessage(`AutoExec: 执行命令时出错 - ${String(error)}`);
        }
    });
}
function updateStatusBar(statusBarItem) {
    statusBarItem.text = `$(${autoExecuteEnabled ? 'check' : 'x'}) AutoExec`;
    statusBarItem.tooltip = `AutoExec: ${autoExecuteEnabled ? '自动执行已启用' : '自动执行已禁用'} (点击切换)`;
    statusBarItem.backgroundColor = autoExecuteEnabled ?
        new vscode.ThemeColor('statusBarItem.prominentBackground') : undefined;
}
function deactivate() {
    // 恢复原始的executeCommand方法
    isInterceptingCommands = false;
}
