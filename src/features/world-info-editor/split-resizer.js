import { actionButton, h } from '../../ui/dom.js';

const MIN_LIST_WIDTH = 220;
const MIN_DETAIL_WIDTH = 320;
const SEPARATOR_WIDTH = 8;
const WIDTH_STEP = 16;

// 只更新 grid 列宽，不重绘表单，避免拖拽打断输入、光标与列表滚动。
export function createSplitResizer(view, onCommit) {
    let active = null;
    const handle = h('div', {
        className: 'wie-splitter', tabIndex: 0,
        attrs: {
            role: 'separator', 'aria-orientation': 'vertical', 'aria-label': '条目列表宽度',
            title: '拖拽调整列表宽度；方向键微调，Home / End 调到最窄 / 最宽。',
        },
    });
    const element = h('div', { className: 'wie-resizer' }, handle);
    return {
        element,
        get isDragging() { return active !== null; },
        bind(split, list) {
            const enabled = () => split.ownerDocument.defaultView.getComputedStyle(split).display === 'grid';
            const maxWidth = () => Math.max(MIN_LIST_WIDTH, split.getBoundingClientRect().width - SEPARATOR_WIDTH - MIN_DETAIL_WIDTH);
            const sync = () => {
                if (!enabled()) return;
                handle.setAttribute('aria-valuemin', String(MIN_LIST_WIDTH));
                handle.setAttribute('aria-valuemax', String(Math.round(maxWidth())));
                const width = Math.round(list.getBoundingClientRect().width);
                handle.setAttribute('aria-valuenow', String(width));
                handle.setAttribute('aria-valuetext', `${width} 像素`);
            };
            const apply = width => {
                view.listWidth = Math.min(maxWidth(), Math.max(MIN_LIST_WIDTH, width));
                split.style.setProperty('--wie-list-width', `${view.listWidth}px`);
                sync();
            };
            const adjust = delta => {
                if (!enabled() || active) return;
                apply(list.getBoundingClientRect().width + delta);
                onCommit(view.listWidth);
            };
            // 按钮与 separator 同级，避免 separator 的呈现型子节点语义吞掉按钮。
            const controls = h('div', { className: 'wie-resizer-controls' },
                actionButton('‹', () => adjust(-WIDTH_STEP), { ariaLabel: '缩窄条目列表', title: '缩窄条目列表' }),
                actionButton('›', () => adjust(WIDTH_STEP), { ariaLabel: '加宽条目列表', title: '加宽条目列表' }),
            );
            element.append(controls);
            const down = event => {
                if (event.button !== 0 || active || !enabled()) return;
                active = { id: event.pointerId, x: event.clientX, width: list.getBoundingClientRect().width, preferred: view.listWidth };
                handle.setPointerCapture(event.pointerId);
                handle.classList.add('is-dragging');
                event.preventDefault();
            };
            const move = event => {
                if (!active || event.pointerId !== active.id || !enabled()) return;
                apply(active.width + event.clientX - active.x);
            };
            const finish = event => {
                if (!active || event.pointerId !== active.id) return;
                const previous = active;
                active = null;
                if (event.type !== 'pointerup') {
                    view.listWidth = previous.preferred;
                    if (view.listWidth === null) split.style.removeProperty('--wie-list-width');
                    else split.style.setProperty('--wie-list-width', `${view.listWidth}px`);
                    sync();
                }
                handle.classList.remove('is-dragging');
                if (handle.hasPointerCapture(previous.id)) handle.releasePointerCapture(previous.id);
                if (event.type === 'pointerup' && view.listWidth !== previous.preferred) onCommit(view.listWidth);
            };
            const keydown = event => {
                if (event.target !== handle || !enabled() || active) return;
                const widths = {
                    ArrowLeft: list.getBoundingClientRect().width - WIDTH_STEP,
                    ArrowRight: list.getBoundingClientRect().width + WIDTH_STEP,
                    Home: MIN_LIST_WIDTH, End: maxWidth(),
                };
                if (!Object.hasOwn(widths, event.key)) return;
                event.preventDefault();
                apply(widths[event.key]);
                onCommit(view.listWidth);
            };
            const listeners = { pointerdown: down, pointermove: move, pointerup: finish, pointercancel: finish, lostpointercapture: finish, keydown };
            for (const [type, listener] of Object.entries(listeners)) handle.addEventListener(type, listener);
            if (view.listWidth !== null) split.style.setProperty('--wie-list-width', `${view.listWidth}px`);
            const observer = new ResizeObserver(sync);
            observer.observe(split);
            sync();
            this.dispose = () => {
                observer.disconnect();
                for (const [type, listener] of Object.entries(listeners)) handle.removeEventListener(type, listener);
                if (active && handle.hasPointerCapture(active.id)) handle.releasePointerCapture(active.id);
                active = null;
                handle.classList.remove('is-dragging');
                controls.remove();
            };
        },
    };
}
