import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountWorldInfoEditorPage } from '../src/features/world-info-editor/WorldInfoEditorPage.js';
import { WorldInfoEditorRuntime } from '../src/features/world-info-editor/runtime.js';
import { createNewEntry } from '../src/features/world-info-editor/schema.js';

const cleanups = [];
afterEach(() => {
    cleanups.splice(0).reverse().forEach(cleanup => cleanup());
    vi.unstubAllGlobals();
});

async function mountEditor(existingHost, existingRuntime) {
    const target = document.body.appendChild(document.createElement('div'));
    const world = { entries: { 1: createNewEntry(1, '第一条'), 2: createNewEntry(2, '第二条') } };
    const storage = new Map();
    const host = existingHost ?? {
        listWorldInfoNames: () => ['测试世界书'],
        activeWorldInfoBindings: () => [{ name: '测试世界书', source: 'chat' }],
        loadWorldInfoFresh: async () => structuredClone(world),
        saveWorldInfo: vi.fn(),
        globalGet: vi.fn(async key => structuredClone(storage.get(key))),
        globalSet: vi.fn(async (key, value) => { storage.set(key, structuredClone(value)); }),
    };
    const runtime = existingRuntime ?? new WorldInfoEditorRuntime(host);
    const dispose = mountWorldInfoEditorPage(target, { runtime, enabled: true, setEnabled: vi.fn() });
    cleanups.push(() => { dispose(); target.remove(); });
    await vi.waitFor(() => expect(target.querySelectorAll('.wie-card')).toHaveLength(2));
    return { target, runtime, host, dispose };
}

// happy-dom 不加载页面样式、不计算 grid 布局，也不实现指针捕获；只替代这些浏览器边界。
function mockLayout(target, initialWidth = 1000) {
    const split = target.querySelector('.wie-split-view');
    split.style.display = 'grid';
    const pane = target.querySelector('.wie-list-pane');
    const separator = target.querySelector('[role="separator"]');
    expect(separator).not.toBeNull();
    let width = initialWidth;
    split.getBoundingClientRect = () => ({ left: 100, width });
    pane.getBoundingClientRect = () => ({
        width: Math.max(220, Math.min(width - 328, parseFloat(split.style.getPropertyValue('--wie-list-width')) || width * 0.38)),
    });
    let captured = null;
    separator.setPointerCapture = vi.fn(id => { captured = id; });
    separator.hasPointerCapture = id => captured === id;
    separator.releasePointerCapture = vi.fn(() => { captured = null; });
    const pointer = (type, clientX, pointerId = 1, button = 0) => separator.dispatchEvent(new PointerEvent(type, {
        clientX, pointerId, button, bubbles: true, cancelable: true,
    }));
    const listWidth = () => parseFloat(split.style.getPropertyValue('--wie-list-width'));
    return { split, pane, separator, pointer, listWidth, resize: next => { width = next; } };
}

describe('world info editor split resizing', () => {
    it('drags without rebuilding the editor, clamps both panes, and keeps width through entry changes', async () => {
        const { target, runtime, host } = await mountEditor();
        const { split, separator, pointer, listWidth } = mockLayout(target);
        const textarea = target.querySelector('.wie-textarea');
        textarea.focus();
        textarea.setSelectionRange(0, 0);
        target.querySelector('.wie-card-list').scrollTop = 500;
        expect(separator.getAttribute('aria-orientation')).toBe('vertical');
        expect(separator.getAttribute('aria-label')).toContain('宽度');

        pointer('pointerdown', 484, 1, 2); // 右键不开始拖拽。
        pointer('pointermove', 584);
        expect(split.style.getPropertyValue('--wie-list-width')).toBe('');
        pointer('pointerdown', 484);
        expect(separator.setPointerCapture).toHaveBeenCalledWith(1);
        pointer('pointermove', 584, 2); // 另一根手指不影响当前手势。
        expect(split.style.getPropertyValue('--wie-list-width')).toBe('');
        pointer('pointermove', 584);
        expect(listWidth()).toBe(480);
        expect(separator.getAttribute('aria-valuenow')).toBe('480');
        expect(target.querySelector('.wie-textarea')).toBe(textarea);
        expect(document.activeElement).toBe(textarea);
        expect(target.querySelector('.wie-card-list').scrollTop).toBe(500);

        textarea.blur();
        runtime.notify(); // 保存等异步通知不能打断正在进行的拖拽。
        expect(target.querySelector('[role="separator"]')).toBe(separator);
        pointer('pointermove', 2000);
        expect(listWidth()).toBe(672); // 给编辑区留下 320px，分隔条占 8px。
        pointer('pointermove', -100);
        expect(listWidth()).toBe(220);
        pointer('pointermove', 584);
        pointer('pointerup', 584);
        expect(separator.releasePointerCapture).toHaveBeenCalledWith(1);
        expect(separator.classList.contains('is-dragging')).toBe(false);

        target.querySelector('.wie-card[data-uid="2"]').click();
        await vi.waitFor(() => expect(runtime.state.selectedUid).toBe(2));
        expect(target.querySelector('.wie-split-view').style.getPropertyValue('--wie-list-width')).toBe('480px');
        expect(target.querySelector('.wie-card-list').scrollTop).toBe(500);
        expect(host.saveWorldInfo).not.toHaveBeenCalled();
    });

    it('persists only completed drags and restores width after remounting or recreating the runtime', async () => {
        const { target, host, runtime, dispose } = await mountEditor();
        const { pointer } = mockLayout(target);
        pointer('pointerdown', 500);
        pointer('pointermove', 600);
        expect(host.globalSet).not.toHaveBeenCalled();
        pointer('pointerup', 600);
        await vi.waitFor(() => expect(host.globalSet).toHaveBeenCalledWith('world-info-editor-layout-v1', {
            schemaVersion: 1, listWidth: 480,
        }));
        dispose();
        const remounted = await mountEditor(host, runtime);
        expect(mockLayout(remounted.target).listWidth()).toBe(480);
        remounted.dispose();
        const reopened = await mountEditor(host);
        expect(mockLayout(reopened.target).listWidth()).toBe(480);
        expect(host.saveWorldInfo).not.toHaveBeenCalled();
    });

    it('saves keyboard and button changes but not cancelled or interrupted drags', async () => {
        const { target, host, dispose } = await mountEditor();
        const { separator, pointer } = mockLayout(target);
        separator.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
        target.querySelector('button[aria-label="加宽条目列表"]').click();
        await vi.waitFor(() => expect(host.globalSet).toHaveBeenCalledTimes(2));
        expect(await host.globalGet('world-info-editor-layout-v1')).toEqual({ schemaVersion: 1, listWidth: 412 });
        pointer('pointerdown', 500);
        pointer('pointermove', 600);
        pointer('pointercancel', 600);
        pointer('pointerdown', 500);
        pointer('pointermove', 700);
        dispose();
        const reopened = await mountEditor(host);
        expect(mockLayout(reopened.target).listWidth()).toBe(412);
        expect(host.globalSet).toHaveBeenCalledTimes(2);
    });

    it('reports layout save failure without losing the current width or affecting world data, and allows retry', async () => {
        const { target, host } = await mountEditor();
        host.globalSet.mockRejectedValueOnce(new Error('存储不可用'));
        const { separator, listWidth } = mockLayout(target);
        separator.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
        await vi.waitFor(() => expect(target.textContent).toContain('分栏宽度保存失败'));
        expect(listWidth()).toBe(396);
        target.querySelector('button[aria-label="加宽条目列表"]').click();
        await vi.waitFor(async () => expect(await host.globalGet('world-info-editor-layout-v1')).toEqual({ schemaVersion: 1, listWidth: 412 }));
        expect(host.saveWorldInfo).not.toHaveBeenCalled();
    });

    it('supports keyboard bounds and single-click width adjustments', async () => {
        const { target } = await mountEditor();
        const { separator, listWidth } = mockLayout(target);
        const key = name => separator.dispatchEvent(new KeyboardEvent('keydown', { key: name, cancelable: true }));
        separator.focus();
        key('ArrowRight');
        expect(listWidth()).toBe(396);
        key('ArrowLeft');
        expect(listWidth()).toBe(380);
        key('Home');
        expect(listWidth()).toBe(220);
        key('End');
        expect(listWidth()).toBe(672);
        expect(document.activeElement).toBe(separator);

        const narrower = target.querySelector('button[aria-label="缩窄条目列表"]');
        const wider = target.querySelector('button[aria-label="加宽条目列表"]');
        narrower.dispatchEvent(new PointerEvent('pointerdown', { button: 0, pointerId: 1, bubbles: true }));
        expect(separator.setPointerCapture).not.toHaveBeenCalled();
        narrower.click();
        expect(listWidth()).toBe(656);
        wider.click();
        expect(listWidth()).toBe(672);
    });

    it.each(['pointercancel', 'lostpointercapture'])('restores the starting width on %s and can drag again', async ending => {
        const { target } = await mountEditor();
        const { separator, pointer, listWidth } = mockLayout(target);
        separator.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
        expect(listWidth()).toBe(396);
        pointer('pointerdown', 500);
        pointer('pointermove', 600);
        expect(listWidth()).toBe(496);
        pointer(ending, 600);
        expect(listWidth()).toBe(396);
        expect(separator.classList.contains('is-dragging')).toBe(false);
        pointer('pointerdown', 500);
        pointer('pointermove', 520);
        pointer('pointerup', 520);
        expect(listWidth()).toBe(416);
    });

    it('ignores resizing in the mobile single-pane layout and restores the percentage default when a first drag is cancelled', async () => {
        const { target } = await mountEditor();
        const { split, separator, pointer } = mockLayout(target);
        pointer('pointerdown', 500);
        pointer('pointermove', 600);
        pointer('pointercancel', 600);
        expect(split.style.getPropertyValue('--wie-list-width')).toBe('');
        expect(separator.getAttribute('aria-valuenow')).toBe('380');

        split.style.display = 'flex';
        pointer('pointerdown', 500);
        pointer('pointermove', 600);
        separator.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
        target.querySelector('button[aria-label="加宽条目列表"]').click();
        expect(split.style.getPropertyValue('--wie-list-width')).toBe('');
        expect(separator.classList.contains('is-dragging')).toBe(false);
    });

    it('updates bounds as the container shrinks and cleans observers and active gestures on redraw or unmount', async () => {
        const observers = [];
        vi.stubGlobal('ResizeObserver', class {
            constructor(callback) { this.callback = callback; this.disconnect = vi.fn(); observers.push(this); }
            observe() {}
        });
        const { target, runtime, dispose } = await mountEditor();
        const { split, separator, pointer, resize } = mockLayout(target);
        const observer = observers.at(-1);
        separator.dispatchEvent(new KeyboardEvent('keydown', { key: 'End' }));
        resize(700);
        observer.callback();
        expect(separator.getAttribute('aria-valuemax')).toBe('372');
        expect(separator.getAttribute('aria-valuenow')).toBe('372');
        expect(split.style.getPropertyValue('--wie-list-width')).toBe('672px');

        runtime.notify();
        expect(observer.disconnect).toHaveBeenCalledOnce();
        const next = mockLayout(target);
        next.pointer('pointerdown', 500);
        next.pointer('pointermove', 550);
        const remembered = next.split.style.getPropertyValue('--wie-list-width');
        dispose();
        expect(next.separator.releasePointerCapture).toHaveBeenCalledWith(1);
        expect(observers.at(-1).disconnect).toHaveBeenCalledOnce();
        next.pointer('pointermove', 900);
        expect(next.split.style.getPropertyValue('--wie-list-width')).toBe(remembered);
        pointer('pointermove', 900); // 已卸载的旧分隔条不再响应。
    });
});
