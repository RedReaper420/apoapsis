
const selector = document.getElementById('script-select');
const filterCache = openFilterCache();
const pendingLoads = new Map();

selector.addEventListener('change', event => {
	handleScriptChange(event.target.value);
});

const scriptTextarea = document.getElementById('predicate');
const preTextarea = document.getElementById('pregen');
const postTextarea = document.getElementById('postgen');

let scriptRequestId = 0;
let appliedScriptId = '';

async function openFilterCache() {
	try {
		return await globalThis.caches?.open('apoapsis-filters-v1');
	}
	catch (error) {
		console.warn('Filter cache is unavailable:', error);
	}
}

async function fetchFilterFile(name, read) {
	const cacheKey = new URL(`./filters/${name}`, document.baseURI);
	const url = new URL(cacheKey);
	url.searchParams.set('t', Date.now());

	let response;
	let content;
	try {
		response = await fetch(url, { cache: 'no-store' });
		if (response.status >= 500)
			throw new Error(`Filter file loading error: ${name} (HTTP ${response.status})`);
		if (response.ok)
			content = await read(response.clone());
	}
	catch (error) {
		try {
			const cached = await (await filterCache)?.match(cacheKey);
			if (cached)
				return await read(cached);
		}
		catch (cacheError) {
			console.warn('Failed to read cached filter file:', cacheError);
		}
		throw error;
	}

	if (!response.ok)
		throw new Error(`Filter file loading error: ${name} (HTTP ${response.status})`);

	try {
		await (await filterCache)?.put(cacheKey, response);
	}
	catch (error) {
		console.warn('Failed to cache filter file:', error);
	}
	return content;
}

function loadFilterFile(name, read = response => response.text()) {
	// A selection can share a request already started by preloading.
	if (!pendingLoads.has(name)) {
		pendingLoads.set(name, fetchFilterFile(name, read).finally(() => pendingLoads.delete(name)));
	}
	return pendingLoads.get(name);
}

function getScriptFiles(id, pre, post) {
	return [`${id}.js`, pre ? `${id}.pre.js` : null, post ? `${id}.post.js` : null];
}

async function handleScriptChange(id) {
	const requestId = ++scriptRequestId;
	const selected = selector.selectedOptions[0];

	if (!selected || !id) {
		// Flush scripts
		scriptTextarea.value = '';
		preTextarea.value = '';
		postTextarea.value = '';
		appliedScriptId = '';
		return;
	}

	const files = getScriptFiles(id, selected.dataset.pre === 'true', selected.dataset.post === 'true');
	try {
		const [predicate, pre, post] = await Promise.all(files.map(name => name ? loadFilterFile(name) : ''));
		// A newer selection may have finished while these requests were in flight.
		if (requestId !== scriptRequestId)
			return;

		scriptTextarea.value = predicate;
		preTextarea.value = pre;
		postTextarea.value = post;
		appliedScriptId = id;
	}
	catch (error) {
		if (requestId === scriptRequestId) {
			selector.value = appliedScriptId;
			console.error('Failed to load filter script:', error);
		}
	}
}

async function initSelector() {
	try {
		const groups = await loadFilterFile('_filters.json', response => response.json());
		const optionsContainer = document.getElementById('select-options');
		const files = new Set();

		groups.forEach(group => {
			const optionGroup = document.createElement('optgroup');
			optionGroup.label = group.thumb + group.groupName;

			group.scripts.forEach(item => {
				const option = document.createElement('option');

				// Metadata
				option.value = `${item.script}`;
				option.dataset.pre = String(item.pre);
				option.dataset.post = String(item.post);
				getScriptFiles(item.script, item.pre, item.post).filter(Boolean).forEach(name => files.add(name));

				// "Thumbnail"
				const thumb = document.createElement('span');
				thumb.classList.add('script-item', 'thumb');
				thumb.innerHTML = item.thumb;
				option.appendChild(thumb);

				// Script name
				const name = document.createElement('q');
				name.classList.add('script-item', 'name');
				name.innerHTML = item.name;
				option.appendChild(name);

				// Script description
				const desc = document.createElement('i');
				desc.classList.add('script-item', 'desc');
				desc.innerHTML = item.desc;
				option.appendChild(desc);

				// Rarity
				const rarity = document.createElement('sub');
				rarity.classList.add('script-item', 'desc');
				rarity.innerText = '1/' + item.rarity;
				option.appendChild(rarity);

				optionGroup.appendChild(option);
			});

			optionsContainer.appendChild(optionGroup);
		});

		if (await filterCache)
			await Promise.allSettled([...files].map(name => loadFilterFile(name)));
	}
	catch (error) {
		console.error(error);
	}
}

initSelector();
