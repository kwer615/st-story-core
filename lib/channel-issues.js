// Only these codes and numeric HTTP statuses cross the diagnostic boundary.
// In particular, JSON.parse errors can contain pieces of a player's text.
const messages = {
    network: '直连失败，请检查网络或在模型方案里试用酒馆转发',
    relay: '酒馆转发不可用，请检查登录状态和酒馆的聊天补全接口',
    relayPath: '酒馆转发需要标准接口，请填到 /v1 或 /chat/completions',
    relayNetwork: '连接酒馆失败，未切换到直连',
    relayList: '酒馆没有返回模型列表，请检查方案地址和密钥',
    timeout: '请求超时',
    http: '模型请求失败',
    blocked: '模型服务拦截了本次内容，未写入',
    service: '接口返回错误，未收到模型结果',
    stream: '上游连接中断，工具回复未结束，未写入',
    body: '响应不是有效的 JSON 或事件流',
    empty: '模型没有返回结果',
    invalidCall: '模型服务未完成工具调用，未写入',
    index: '无效的工具序号',
    mixed: '工具返回格式错误',
    refused: '模型拒绝了本次请求，未写入',
    reasoning: '推理用尽输出额度，没有生成正文',
    length: '模型返回被截断，未覆盖已保存的内容',
    multiple: 'K 猫返回多个或无效结果，未写入',
    wrongTool: '副模型未提交本轮结果，工具不匹配，未写入',
    context: '只收到了 context，未提交本轮结果',
    noTool: '强制工具通道没有收到 kmiao_reply，未写入',
    wrapper: 'K 猫缺少 game_content，未写入',
    syntax: '模型未返回有效 JSON',
    arguments: '工具参数不是有效 JSON',
    object: '模型未返回有效对象',
    list: '缺少本轮必填清单，未写入',
    picks: '未收到本轮的 picks 清单，未写入',
    backup: '备份未完成，请查看设置中的备份与恢复',
    save: '校验或保存失败',
    local: '本地处理未完成',
};
export const issueCode = code => typeof code === 'string' && Object.hasOwn(messages,code) ? code : 'local';
export const issueText = code => messages[issueCode(code)];
export function issue(code, status) {
    const http = Number.isInteger(status) && status >= 100 && status <= 599 ? status : undefined;
    const transient = ['network','relayNetwork','stream','timeout'].includes(code) ||
        (code === 'http' && [408,429,500,502,503,504].includes(http));
    return Object.assign(Error(issueText(code) + (http ? ' HTTP ' + http : '')), {
        code, http, transient,
        // A fresh generation can fix broken JSON. Do not spend the transport
        // retry budget resending the same prompt for a recurring format fault.
        regenerate: ['syntax','arguments','empty'].includes(code),
    });
}
export function diagnostic(error) {
    const code = error?.name === 'TimeoutError' ? 'timeout' : error?.code;
    return { issue: issueCode(code), http: error?.http };
}
export function problemText({ issue, http }) {
    return (Number.isInteger(http) ? 'HTTP ' + http + ' · ' : '') + issueText(issue);
}
