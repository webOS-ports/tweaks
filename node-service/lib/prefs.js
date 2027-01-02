// Copyright (c) 2026 Herman van Hazendonk
// Derived from the old service's assistants/utils-prefs.js, by the
// authors of the Tweaks app and service (see MIT-NOTICE), licensed under the
// MIT License; that notice and its permission notice are in MIT-NOTICE.
// SPDX-License-Identifier: GPL-3.0-or-later

'use strict';

/*
	The tweaks store: one db8 object of kind org.webosports.tweaks:1, which
	the Tweaks app reads directly and /get and /set answer from. It holds a
	property per category (browser, calendar, ..., luna, phone, system, and
	any other a preference file names), each a property per group (lower
	case), each a list of the tweaks in it:

	  {owner, type, key, restart, prefserv, help, label, value, ...}

	with min/max (IntegerPicker), choices (ListSelector), input (TextField),
	or path/filter/select (FilePicker). The format is the old service's
	(assistants/utils-prefs.js), unchanged: the Tweaks app, Settings and the
	shell read it.

	The tweaks come from the preference files (*.json) in PREF_DIRS. A scan
	builds the store from them again, keeping the values already chosen.
*/

const fs = require('fs');

const DB_KIND = 'org.webosports.tweaks:1';
const DB = 'luna://com.palm.db';
const PREF_DIRS = ['/usr/palm/services/org.webosports.service.tweaks.prefs/preferences',
	'/media/cryptofs/apps/usr/palm/services/org.webosports.service.tweaks.prefs/preferences'];

function defaultPrefs() {
	return {
		_kind: DB_KIND,
		browser: {},
		calendar: {},
		camera: {},
		clock: {},
		contacts: {},
		email: {},
		messaging: {},
		phone: {},
		system: {}
	};
}

/*
	The tweaks the preference files in dirs declare, with the values already
	chosen in config carried over: what /scan stores.
*/
function buildConfig(config, {dirs = PREF_DIRS, log = console} = {}) {
	const newConfig = {
		_id: config._id,
		_kind: config._kind,
		_rev: config._rev,
		browser: {},
		calendar: {},
		camera: {},
		clock: {},
		contacts: {},
		email: {},
		luna: {},
		messaging: {},
		phone: {},
		system: {}
	};

	// The value the store holds for owner/key in that category and group, else value.
	function chosen(category, group, owner, key, value) {
		// Only the store's own lists of tweaks: a group named "constructor" is not Object's (bug 2).
		const own = (o, k) => o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
		const list = own(config, category) && own(config[category], group) ? config[category][group] : null;
		if (Array.isArray(list)) {
			for (let k = 0; k < list.length; k++) {
				if (list[k] && list[k].owner == owner && list[k].key == key) { /* jshint ignore:line */ // eslint-disable-line eqeqeq
					return list[k].value;
				}
			}
		}
		return value;
	}

	function entry(owner, key, pref, value) {
		const restart = pref.restart ? pref.restart : 'none';
		const prefserv = pref.prefserv ? pref.prefserv : '';
		const help = pref.help ? pref.help : '';
		const label = pref.label ? pref.label : '';
		// The properties in the order the old service wrote them.
		const ordered = type => ({owner, type, key, restart, prefserv, help, label, value});
		switch (pref.type) {
		case 'IntegerPicker':
			return Object.assign(ordered('IntegerPicker'), {min: pref.min ? pref.min : 0, max: pref.max ? pref.max : 100});
		case 'ListSelector':
			return pref.choices ? Object.assign(ordered('ListSelector'), {choices: pref.choices}) : null;
		case 'TextField':
			return Object.assign(ordered('TextField'), {input: pref.input ? pref.input : 'text'});
		case 'ToggleButton':
			return ordered('ToggleButton');
		case 'FilePicker':
			return Object.assign(ordered('FilePicker'), {
				path: pref.path ? pref.path : '/media/internal/downloads',
				filter: pref.filter ? pref.filter : 'files',
				select: pref.select == true ? pref.select : 'single' /* jshint ignore:line */ // eslint-disable-line eqeqeq
			});
		default:
			return null;
		}
	}

	function scanDirectory(path) {
		log.log('Scanning path ' + path);
		let files;
		try {
			files = fs.readdirSync(path);
		} catch (error) {
			return false;
		}
		for (const file of files) {
			if (file.slice(file.length - 5) !== '.json') {
				continue;
			}
			const fileId = file.slice(0, file.length - 5);
			const filePath = path + '/' + file;
			log.log('Reading tweak ' + filePath);
			// A file that cannot be read is left out, as one that is not JSON is (bug 2).
			let jsonData;
			try {
				jsonData = JSON.parse(fs.readFileSync(filePath, 'utf8'));
			} catch (error) {
				log.error('Skipping tweak file ' + filePath + ': ' + error.message);
				continue;
			}
			if (!(jsonData instanceof Array)) {
				continue;
			}
			for (let i = 0; i < jsonData.length; i++) {
				// An entry the store cannot hold is left out, not the scan (bug 2): one that is
				// not an object, or whose category is not a name, or one of the object's own
				// properties (_id, _kind, _rev, _sync).
				if (!jsonData[i] || typeof jsonData[i] !== 'object' || typeof jsonData[i].category !== 'string' ||
					jsonData[i].category.charAt(0) === '_') {
					log.error('Skipping an entry of ' + filePath + ': no category it can be stored under');
					continue;
				}
				const category = jsonData[i].category.toLowerCase();
				const owner = jsonData[i].owner || fileId;
				const prefs = jsonData[i].prefs;
				if (!prefs || !prefs.length) {
					continue;
				}
				if (!Object.prototype.hasOwnProperty.call(newConfig, category)) {
					newConfig[category] = {};
				}
				for (let j = 0; j < prefs.length; j++) {
					// A tweak that is not an object, or whose group is not a name, is left out (bug 2).
					if (!prefs[j] || typeof prefs[j] !== 'object' || !prefs[j].group || typeof prefs[j].group !== 'string' ||
						prefs[j].group === '__proto__') {
						continue;
					}
					const group = prefs[j].group.toLowerCase();
					if (!Object.prototype.hasOwnProperty.call(newConfig[category], group)) {
						newConfig[category][group] = [];
					}
					if (!prefs[j].key || prefs[j].value == undefined) { /* jshint ignore:line */ // eslint-disable-line eqeqeq
						continue;
					}
					const key = prefs[j].key;
					const made = entry(owner, key, prefs[j], chosen(category, group, owner, key, prefs[j].value));
					if (made) {
						newConfig[category][group].push(made);
					}
				}
			}
		}
		return true;
	}

	for (const dir of dirs) {
		scanDirectory(dir);
	}
	return newConfig;
}

/*
	The stored entry for one tweak, or null. The object also holds _id,
	_kind and _rev, which are not categories.
*/
function findTweak(config, owner, key) {
	for (const category in config) {
		if (!config[category] || typeof config[category] !== 'object') {
			continue;
		}
		for (const group in config[category]) {
			const tweaks = config[category][group];
			if (!(tweaks instanceof Array)) {
				continue;
			}
			for (let i = 0; i < tweaks.length; i++) {
				if (tweaks[i].owner == owner && tweaks[i].key == key) { /* jshint ignore:line */ // eslint-disable-line eqeqeq
					return tweaks[i];
				}
			}
		}
	}
	return null;
}

function holdsAll(config, owner, keys) {
	for (let i = 0; i < keys.length; i++) {
		if (!findTweak(config, owner, keys[i])) {
			return false;
		}
	}
	return true;
}

/*
	createPrefs({call, dirs}): the store over db8 (call, the bus's, failing
	as Foundations' PalmCall failed: mojo.palmCall).
*/
function createPrefs({call, dirs = PREF_DIRS, log = console} = {}) {
	/*
		More than one object of the kind: the one written last is kept and
		the others are deleted. A restore of a backup taken on another
		install leaves two, the restored one (with the values chosen) beside
		the one this install's first scan made; the Tweaks app, which reads
		the kind itself, would show whichever db8 lists first. One at a time:
		a second load arriving meanwhile waits for the same answer.
	*/
	let mending = null;
	function keepNewest() {
		if (!mending) {
			mending = (async () => {
				const all = (await call(DB + '/find', {query: {from: DB_KIND}})).results || [];
				if (all.length < 2) {
					return all.length ? all[0] : defaultPrefs();
				}
				let kept = all[0];
				for (const o of all) {
					if ((o._rev || 0) > (kept._rev || 0)) {
						kept = o;
					}
				}
				const ids = all.filter(o => o !== kept).map(o => o._id);
				await call(DB + '/del', {ids});
				log.warn('WebOS Tweaks: ' + all.length + ' preferences objects found, kept ' + kept._id +
					' (the last written) and deleted ' + ids.join(', '));
				return kept;
			})().finally(() => {
				mending = null;
			});
		}
		return mending;
	}

	async function loadPrefs() {
		const result = await call(DB + '/find', {query: {from: DB_KIND, limit: 2}});
		const len = result.results ? result.results.length : 0;
		if (len === 0) {
			return defaultPrefs();
		}
		if (len > 1) {
			return keepNewest();
		}
		return result.results[0];
	}

	async function savePrefs(prefs) {
		await call(DB + '/put', {objects: [prefs]});
		log.log('WebOS Tweaks preferences saved');
		return {returnValue: true};
	}

	const build = config => buildConfig(config, {dirs, log});

	/*
		Writes, one at a time. Each is a load, a change and a put of the
		whole object, so two running together would both start from the same
		_rev, and Settings writes a text tweak on every keystroke.
	*/
	let tail = Promise.resolve();
	function enqueue(work) {
		const done = tail.then(() => work());
		tail = done.catch(() => {});
		return done;
	}

	/*
		The stored object, scanned first if a tweak asked about is not in
		it: then the preference files are read again and the result stored,
		which is what /scan does. Gives the object read back after that.
	*/
	async function loadHolding(owner, keys) {
		const config = await loadPrefs();
		if (holdsAll(config, owner, keys)) {
			return config;
		}
		log.log('WebOS Tweaks: rescanning for ' + owner + '/' + keys.join(','));
		await savePrefs(build(config));
		return loadPrefs();
	}

	// Clients following tweaks through /get with "subscribe": true.
	const subscribers = [];

	function notify(owner, changed) {
		for (const subscriber of subscribers.slice()) {
			if (subscriber.owner != owner) { /* jshint ignore:line */ // eslint-disable-line eqeqeq
				continue;
			}
			const reply = {owner};
			let any = false;
			for (let j = 0; j < subscriber.keys.length; j++) {
				if (Object.prototype.hasOwnProperty.call(changed, subscriber.keys[j])) {
					reply[subscriber.keys[j]] = changed[subscriber.keys[j]];
					any = true;
				}
			}
			if (any) {
				subscriber.replies.push(reply);
			}
		}
	}

	return {
		find: findTweak,
		build,

		// /scan: what the preference files declare, keeping the values set. Queued with the writes.
		scan() {
			return enqueue(async () => savePrefs(build(await loadPrefs())));
		},

		// The stored object for reading the given tweaks; one missing gets the store scanned first.
		async loadFor(owner, keys) {
			const config = await loadPrefs();
			if (holdsAll(config, owner, keys)) {
				return config;
			}
			return enqueue(() => loadHolding(owner, keys));
		},

		/*
			Set the given tweaks of one owner, store them and tell the
			subscribers. -> {changed: {key: value}, unknown: [key]}; a key no
			preference file declares for that owner is left alone and listed.
		*/
		update(owner, values) {
			const keys = Object.keys(values);
			return enqueue(async () => {
				const changed = {};
				const unknown = [];
				const config = await loadHolding(owner, keys);
				let dirty = false;
				for (const key of keys) {
					const tweak = findTweak(config, owner, key);
					if (!tweak) {
						unknown.push(key);
						continue;
					}
					if (JSON.stringify(tweak.value) !== JSON.stringify(values[key])) {
						tweak.value = values[key];
						changed[key] = values[key];
						dirty = true;
					}
				}
				if (!dirty) {
					return {changed, unknown};
				}
				await savePrefs(config);
				notify(owner, changed);
				return {changed, unknown};
			});
		},

		subscribe(owner, keys, replies) {
			const subscriber = {owner, keys, replies};
			subscribers.push(subscriber);
			return subscriber;
		},

		unsubscribe(subscriber) {
			const at = subscribers.indexOf(subscriber);
			if (at >= 0) {
				subscribers.splice(at, 1);
			}
		},

		get subscribers() {
			return subscribers.length;
		}
	};
}

module.exports = {createPrefs, buildConfig, findTweak, holdsAll, defaultPrefs, DB_KIND, PREF_DIRS};
