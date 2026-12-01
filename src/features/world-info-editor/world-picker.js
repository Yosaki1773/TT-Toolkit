import { h } from '../../ui/dom.js';

// 可打字筛选的世界书选择器：聚焦/展开时切入筛选输入（当前世界书留在 placeholder），
// 未选择就失焦或按 Esc 时还原为当前选中名称；输入法组合期间不中断输入。
export function createWorldPicker({ worldNames, activeBindings, selectedWorld, sourceLabels, onSelect }) {
    const items = worldNames.map(name => {
        const binding = activeBindings.find(b => b.name === name);
        const sourceText = binding ? (sourceLabels[binding.source] ?? binding.source) : '';
        const prefix = sourceText ? `[${sourceText}] ` : '';
        return { name, sourceText, label: `${prefix}${name}` };
    });
    const current = items.find(item => item.name === selectedWorld) ?? null;
    const currentLabel = current?.label ?? selectedWorld ?? '';
    const listId = `wie-world-menu-${Math.random().toString(36).slice(2, 8)}`;

    const input = h('input', {
        type: 'text',
        className: 'wie-select wie-world-input',
        value: currentLabel,
        placeholder: items.length ? '输入名称筛选世界书…' : '暂无世界书',
        disabled: items.length === 0,
        attrs: {
            role: 'combobox',
            'aria-label': '选择世界书',
            'aria-autocomplete': 'list',
            'aria-expanded': 'false',
            'aria-controls': listId,
            autocomplete: 'off',
            spellcheck: 'false',
        },
    });
    const toggleBtn = h('button', {
        type: 'button',
        className: 'wie-world-toggle',
        text: '▾',
        disabled: items.length === 0,
        attrs: { 'aria-label': '展开世界书列表', tabindex: '-1' },
    });
    const menu = h('div', {
        id: listId,
        className: 'wie-world-menu',
        hidden: true,
        attrs: { role: 'listbox', 'aria-label': '世界书列表' },
    });
    const picker = h('div', { className: 'wie-world-picker' }, input, toggleBtn, menu);

    let open = false;
    let query = '';
    let filtered = items;
    let activeIndex = -1;

    function syncExpanded() {
        input.setAttribute('aria-expanded', String(open));
        menu.hidden = !open;
        picker.classList.toggle('open', open);
    }

    function renderMenu() {
        const needle = query.trim().toLowerCase();
        filtered = needle
            ? items.filter(item => item.label.toLowerCase().includes(needle))
            : items;
        if (filtered.length === 0) {
            activeIndex = -1;
            menu.replaceChildren(h('div', { className: 'wie-world-empty', text: '未找到匹配的世界书' }));
            return;
        }
        if (activeIndex < 0 || activeIndex >= filtered.length) {
            const selectedIdx = needle ? 0 : filtered.findIndex(item => item.name === selectedWorld);
            activeIndex = selectedIdx >= 0 ? selectedIdx : 0;
        }
        menu.replaceChildren(...filtered.map((item, idx) => {
            const selected = item.name === selectedWorld;
            const active = idx === activeIndex;
            const option = h('button', {
                type: 'button',
                className: `wie-world-option${selected ? ' selected' : ''}${active ? ' active' : ''}`,
                dataset: { world: item.name },
                attrs: { role: 'option', 'aria-selected': String(selected), tabindex: '-1' },
            },
                item.sourceText ? h('span', { className: 'wie-world-badge', text: item.sourceText }) : null,
                h('span', { className: 'wie-world-name', text: item.name }),
            );
            option.addEventListener('click', () => choose(item));
            return option;
        }));
    }

    function openMenu({ preserveInput = false } = {}) {
        if (open || items.length === 0)
            return;
        open = true;
        if (!preserveInput) {
            query = '';
            input.value = '';
        }
        else {
            query = input.value;
        }
        input.placeholder = currentLabel || '输入名称筛选世界书…';
        activeIndex = query.trim() ? 0 : items.findIndex(item => item.name === selectedWorld);
        renderMenu();
        syncExpanded();
    }

    function closeMenu() {
        if (!open)
            return;
        open = false;
        query = '';
        input.value = currentLabel;
        input.placeholder = items.length ? '输入名称筛选世界书…' : '暂无世界书';
        syncExpanded();
    }

    function choose(item) {
        open = false;
        query = '';
        input.value = item.label;
        input.placeholder = '输入名称筛选世界书…';
        syncExpanded();
        if (input.ownerDocument.activeElement === input)
            input.blur();
        if (item.name !== selectedWorld)
            onSelect(item.name);
    }

    function moveActive(delta) {
        if (!open) {
            openMenu();
            return;
        }
        if (filtered.length === 0)
            return;
        activeIndex = (activeIndex + delta + filtered.length) % filtered.length;
        renderMenu();
        menu.children[activeIndex]?.scrollIntoView?.({ block: 'nearest' });
    }

    // mousedown 阻止默认行为，避免点击下拉项或箭头按钮时先触发 input blur 把菜单关掉。
    menu.addEventListener('mousedown', event => event.preventDefault());
    toggleBtn.addEventListener('mousedown', event => event.preventDefault());
    toggleBtn.addEventListener('click', () => {
        if (open) {
            closeMenu();
        }
        else {
            input.focus();
            openMenu();
        }
    });

    input.addEventListener('focus', () => openMenu());
    input.addEventListener('click', () => openMenu());
    input.addEventListener('blur', closeMenu);

    const applyFilter = () => {
        if (!open) {
            openMenu({ preserveInput: true });
            return;
        }
        query = input.value;
        activeIndex = query.trim() ? 0 : items.findIndex(item => item.name === selectedWorld);
        renderMenu();
    };
    input.addEventListener('input', event => {
        if (event.isComposing)
            return;
        applyFilter();
    });
    input.addEventListener('compositionend', applyFilter);

    input.addEventListener('keydown', event => {
        if (event.isComposing || event.keyCode === 229)
            return;
        if (event.key === 'ArrowDown') {
            event.preventDefault();
            moveActive(1);
        }
        else if (event.key === 'ArrowUp') {
            event.preventDefault();
            moveActive(-1);
        }
        else if (event.key === 'Enter') {
            if (!open) {
                openMenu();
                return;
            }
            const targetItem = filtered[activeIndex];
            if (targetItem) {
                event.preventDefault();
                choose(targetItem);
            }
        }
        else if (event.key === 'Escape' && open) {
            event.preventDefault();
            event.stopPropagation();
            closeMenu();
        }
    });

    return picker;
}
