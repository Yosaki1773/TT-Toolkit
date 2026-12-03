import { errorMessage, ToolkitError } from '../../kernel/errors.js';

const LAYOUT_KEY = 'world-info-editor-layout-v1';

// 布局独立于编辑设置与世界书草稿；由 feature runtime 持有，跨页面挂载复用。
export function createSplitLayout(host) {
    let loading = null;
    let pending = Promise.resolve();
    return {
        listWidth: null,
        error: '',
        load() {
            loading ??= (async () => {
                try {
                    const value = await host.globalGet(LAYOUT_KEY);
                    if (value == null) return;
                    if (value.schemaVersion !== 1 || !Number.isFinite(value.listWidth) || value.listWidth < 220)
                        throw new ToolkitError('WORLD_INFO_LAYOUT_INVALID', '分栏布局数据无效。');
                    // 等待读取时发生的新调整优先，不能被旧存储覆盖。
                    if (this.listWidth === null) this.listWidth = value.listWidth;
                }
                catch (error) {
                    this.error = `分栏宽度读取失败，已保留当前布局。${errorMessage(error)}`;
                }
            })();
            return loading;
        },
        save(width) {
            this.listWidth = width;
            const value = { schemaVersion: 1, listWidth: width };
            // 顺序写入，避免较早的异步保存最后完成而覆盖最新宽度；失败后仍可重试。
            pending = pending.catch(() => {}).then(async () => {
                try {
                    await host.globalSet(LAYOUT_KEY, value);
                    this.error = '';
                }
                catch (error) {
                    throw new ToolkitError('WORLD_INFO_LAYOUT_SAVE_FAILED', `分栏宽度保存失败。${errorMessage(error)}`);
                }
            });
            return pending;
        },
    };
}
