

const clone = require( "./clone" );
const {EventEmitter} = require('events');


class YWCache extends EventEmitter {

    constructor( options ){
        super();

        this._ERRORS = {
            "ENOTFOUND": "Key `__key` not found",
            "ECACHEFULL": "Cache max keys amount exceeded",
            "EKEYTYPE": "The key argument has to be of type `string` or `number`. Found: `__key`",
            "EKEYSTYPE": "The keys argument has to be an array.",
            "ETTLTYPE": "The ttl argument has to be a number.",
            "EGENKEYERR": "The prefix argument has to be of type `string`. Found: `__key`"
        };


        if (options == null) { options = {}; }
        this.options = options;

        this.#_initErrors();


        /**
         * @type { Object.<string|number, { t: number, v: any } }
         * @description container for cached data
         */
        this.data = {};

        // module options
        this.options = Object.assign({
            // convert all elements to string
            forceString: false,
            // used standard size for calculating value size
            objectValueSize: 80,
            promiseValueSize: 80,
            arrayValueSize: 40,
            // standard time to live in seconds. 0 = infinity;
            stdTTL: 0,
            // time in seconds to check all data and delete expired keys
            checkperiod: 600,
            // en/disable cloning of variables. If `true` you'll get a copy of the cached variable. If `false` you'll save and get just the reference
            useClones: true,
            // whether values should be deleted automatically at expiration
            deleteOnExpire: true,

            // max amount of keys that are being stored
            maxKeys: -1
        }
        , this.options );

        // statistics container
        this.stats = {
            hits: 0,
            misses: 0,
            keys: 0,
            ksize: 0,
            vsize: 0
        };

        // pre allocate valid keytypes array
        this.validKeyTypes = ["string", "number"];

        // initalize checking period
        this.#_checkData();
    }

    /**
     * get a cached key and change the stats
     * @param {string|number} key - cache key
     * @returns { any | undefined }
     */
    get( key ){
        // handle invalid key types
        let err;
        if ((err = this.#_isInvalidKey( key )) != null) {
            throw err;
        }

        // get data and increment stats
        if ((this.data[ key ] != null) && this.#_check( key, this.data[ key ] )) {
            this.stats.hits++;
            const _ret = this.#_unwrap( this.data[ key ] );
            // return data
            return _ret;
        } else {
            // if not found return undefined
            this.stats.misses++;
            return undefined;
        }
    }

    /**
     * get multiple cached keys at once and change the stats
     * @param {string[]| number[]} keys an array of keys
     * @returns { any[] }
     */
    mget( keys ){
        // convert a string to an array of one key
        if (!Array.isArray( keys )) {
            const _err = this.#_error( "EKEYSTYPE" );
            throw _err;
        }

        // define return
        const oRet = {};
        for (let key of Array.from(keys)) {
            // handle invalid key types
            var err;
            if ((err = this.#_isInvalidKey( key )) != null) {
                throw err;
            }

            // get data and increment stats
            if ((this.data[ key ] != null) && this.#_check( key, this.data[ key ] )) {
                this.stats.hits++;
                oRet[ key ] = this.#_unwrap( this.data[ key ] );
            } else {
                // if not found return a error
                this.stats.misses++;
            }
        }

        // return all found keys
        return oRet;
    }

    /**
     * get multiple cached keys at once and change the stats
     * @param {string} keyPrefix key prefix to search for
     * @returns { cnt: number, data: Object.<string, any> }
     */
    getByPrefix( keyPrefix ){
        // convert a string to an array of one key
        if (typeof keyPrefix !== "string" || keyPrefix.length === 0) {
            const _err = this.#_error( "EKEYSTYPE" );
            throw _err;
        }

        // define return
        let cnt = 0;
        const oRet = {};

        for( let key in this.data ) {
            if( key.startsWith( keyPrefix) ) {
                // get data and increment stats
                if ((this.data[ key ] != null) && this.#_check( key, this.data[ key ] )) {
                    this.stats.hits++;
                    cnt++;
                    oRet[ key ] = this.#_unwrap( this.data[ key ] );
                } else {
                    // if not found return a error
                    this.stats.misses++;
                }
            }
        }

        // return all found keys
        return {cnt, data: oRet};
    }

    /**
     * get multiple cached keys at once and change the stats
     * @param {string} keySuffix key suffix to search for
     * @returns { any[] }
     */
    getBySuffix( keySuffix ){
        // convert a string to an array of one key
        if (typeof keySuffix !== "string" || keySuffix.length === 0) {
            const _err = this.#_error( "EKEYSTYPE" );
            throw _err;
        }

        // define return
        const oRet = {};
        let cnt = 0;

        for( let key in this.data ) {
            if( key.endsWith( keySuffix) ) {
                // get data and increment stats
                if ((this.data[ key ] != null) && this.#_check( key, this.data[ key ] )) {
                    this.stats.hits++;
                    cnt++;
                    oRet[ key ] = this.#_unwrap( this.data[ key ] );
                } else {
                    // if not found return a error
                    this.stats.misses++;
                }
            }
        }

        // return all found keys
        return { cnt, data: oRet};
    }

    /**
     * set a cached key and change the stats
     * @param {string|number} key cache key
     * @param {*} value An element to cache. If the option `option.forceString` is `true` the module trys to translate it to a serialized JSON
     * @param {number?} ttl ( optional ) The time to live in seconds.
     * @returns 
     */
    set( key, value, ttl ){
        // check if cache is overflowing
        let err;
        if ((this.options.maxKeys > -1) && (this.stats.keys >= this.options.maxKeys)) {
            const _err = this.#_error( "ECACHEFULL" );
            throw _err;
        }

        // force the data to string
        if (this.options.forceString && (typeof value !== "string")) {
            value = JSON.stringify( value );
        }

        // set default ttl if not passed
        if (ttl == null) {
            ttl = this.options.stdTTL;
        }

        // handle invalid key types
        if ((err = this.#_isInvalidKey( key )) != null) {
            throw err;
        }

        // internal helper variables
        let existent = false;

        // remove existing data from stats
        if (this.data[ key ]) {
            existent = true;
            this.stats.vsize -= this.#_getValLength( this.#_unwrap( this.data[ key ], false ) );
        }

        // set the value
        this.data[ key ] = this._wrap( value, ttl );
        this.stats.vsize += this.#_getValLength( value );

        // only add the keys and key-size if the key is new
        if (!existent) {
            this.stats.ksize += this.#_getKeyLength( key );
            this.stats.keys++;
        }

        this.emit( "set", key, value );

        // return true
        return true;
    }


    /**
     * in the event of a cache miss (no value is assinged to given cache key), 
     * value will be written to cache and returned. In case of cache hit, 
     * cached value will be returned without executing given value. 
     * If the given value is type of `Function`, it will be executed and returned result will be fetched
     * 
     * @param {string|number} key cache key
     * @param {number?} ttl ( optional ) The time to live in seconds.
     * @param {*} value if `Function` type is given, it will be executed and returned value will be fetched, otherwise the value itself is fetched
     * @returns {any}
     * 
     * @example
     * 
     * myCache.fetch("myKey", 10, () => "my_String value")
     * 
     * myCache.fetch("myKey", "my_String value")
     * 
     * @endexample
     */
    fetch( key, ttl, value ){
        // check if cache is hit
        if (this.has( key )) {
            return this.get( key );
        }
        if (typeof value === 'undefined') {
            value = ttl;
            ttl = undefined;
        }
        const _ret = typeof value === 'function' ? value() : value;
        this.set( key, _ret, ttl );
        return _ret;
    }



    /**
     * set multiple keys at once
     * @param {{key:string, val:any, ttl?:number}[]} keyValueSet an array of objects which include key, value, and ttl
     * @returns 
     */
    mset( keyValueSet ) {
        // check if cache is overflowing
        let _err, key, keyValuePair, ttl, val;
        if ((this.options.maxKeys > -1) && ((this.stats.keys + keyValueSet.length) >= this.options.maxKeys)) {
            _err = this.#_error( "ECACHEFULL" );
            throw _err;
        }
    
        // loop over keyValueSet to validate key and ttl

        for (keyValuePair of Array.from(keyValueSet)) {
            var err;
            ({ key, val, ttl } = keyValuePair);

            // check if there is ttl and it's a number
            if (ttl && (typeof ttl !== "number")) {
                _err = this.#_error( "ETTLTYPE" );
                throw _err;
            }


            // handle invalid key types
            if ((err = this.#_isInvalidKey( key )) != null) {
                throw err;
            }
        }

        for (keyValuePair of Array.from(keyValueSet)) {
            ({ key, val, ttl } = keyValuePair);
            this.set(key, val, ttl);
        }
        return true;
    }


    /**
     * remove keys
     * @param {string|number|string[]|number[]} keys cache key to delete or an array of cache keys
     * @returns 
     */
    del( keys ){
        // convert keys to an array of itself
        if (!Array.isArray( keys )) {
            keys = [ keys ];
        }

        let delCount = 0;
        for (let key of Array.from(keys)) {
            // handle invalid key types
            var err;
            if ((err = this.#_isInvalidKey( key )) != null) {
                throw err;
            }
            // only delete if existent
            if (this.data[ key ] != null) {
                // calc the stats
                this.stats.vsize -= this.#_getValLength( this.#_unwrap( this.data[ key ], false ) );
                this.stats.ksize -= this.#_getKeyLength( key );
                this.stats.keys--;
                delCount++;
                // delete the value
                const oldVal = this.data[ key ];
                delete this.data[ key ];
                // return true
                this.emit( "del", key, oldVal.v );
            }
        }


        return delCount;
    }


    /**
     * remove keys by prefix
     * @param {string} prefix remove all keys with the given prefix
     * @returns 
     */
    delByPrefix( prefix ){
        let delCount = 0;

        for(let key in this.data) {
            if( key.startsWith( prefix) && this.data[ key ] != null) {
                // calc the stats
                this.stats.vsize -= this.#_getValLength( this.#_unwrap( this.data[ key ], false ) );
                this.stats.ksize -= this.#_getKeyLength( key );
                this.stats.keys--;
                delCount++;
                // delete the value
                const oldVal = this.data[ key ];
                delete this.data[ key ];
                // return true
                this.emit( "del", key, oldVal.v );
            }
        }

        return delCount;
    }

    /**
     * remove keys by suffix
     * @param {string} suffix remove all keys with the given suffix
     * @returns 
     */
    delBySuffix( suffix ){
        let delCount = 0;

        for(let key in this.data) {
            if( key.endsWith( suffix) && this.data[ key ] != null) {
                // calc the stats
                this.stats.vsize -= this.#_getValLength( this.#_unwrap( this.data[ key ], false ) );
                this.stats.ksize -= this.#_getKeyLength( key );
                this.stats.keys--;
                delCount++;
                // delete the value
                const oldVal = this.data[ key ];
                delete this.data[ key ];
                // return true
                this.emit( "del", key, oldVal.v );
            }
        }

        return delCount;
    }


    /**
     * get the cached value and remove the key from the cache.
     * Equivalent to calling `get(key)` + `del(key)`.
     * Useful for implementing `single use` mechanism such as OTP, where once a value is read it will become obsolete.
     * 
     * @param {string|number} key cache key
     * @returns 
     */
    take( key ){
        const _ret = this.get(key);
        if (_ret != null) {
            this.del(key);
        }
        return _ret;
    }


    /**
     * reset or redefine the ttl of a key. `ttl` = 0 means infinite lifetime.
     * If `ttl` is not passed the default ttl is used.
     * If `ttl` < 0 the key will be deleted.
     * 
     * @param {string|number} key cache key to reset the ttl value} key 
     * @param {number?} ttl ( optional ) The time to live in seconds. 
     * @returns {boolean}
     */
    ttl(key, ttl) {
        let err;
        if (!ttl) { ttl = this.options.stdTTL; }
        if (!key) {
            return false;
        }

        // handle invalid key types
        if ((err = this.#_isInvalidKey( key )) != null) {
            throw err;
        }

        // check for existent data and update the ttl value
        if ((this.data[ key ] != null) && this.#_check( key, this.data[ key ] )) {
            // if ttl < 0 delete the key. otherwise reset the value
            if (ttl >= 0) {
                this.data[ key ] = this._wrap( this.data[ key ].v, ttl, false );
            } else {
                this.del( key );
            }
            return true;
        } else {
            // return false if key has not been found
            return false;
        }

    }



    /**
     * receive the ttl of a key.
     * @param {string|number} key cache key to check the ttl value of
     * @returns 
     */
    getTtl( key ){
        let err;
        if (!key) {
            return undefined;
        }

        // handle invalid key types
        if ((err = this.#_isInvalidKey( key )) != null) {
            throw err;
        }

        // check for existant data and update the ttl value
        if ((this.data[ key ] != null) && this.#_check( key, this.data[ key ] )) {
            const _ttl = this.data[ key ].t;
            return _ttl;
        } else {
            // return undefined if key has not been found
            return undefined;
        }

    }

    /**
     * list all keys within this cache
     * @returns {string[]}
     */
    keys( ){
        return Object.keys( this.data );
    }


    /**
     * Check if a key is cached
     * @param {string|number} key cache key to check the ttl value
     * @returns {boolean}
     */
    has( key ){
        return ((this.data[ key ] != null) && this.#_check( key, this.data[ key ] ));
    }


    /**
     * et the stats
     * @returns {import(".").Stats }
     */
    getStats() {
        return this.stats;
    }


    /**
     * flush the whole data and reset the stats
     * @param {*} _startPeriod 
     */
    flushAll( _startPeriod ){
        // parameter just for testing

        // set data empty
        if (_startPeriod == null) { _startPeriod = true; }
        this.data = {};

        // reset stats
        this.stats = {
            hits: 0,
            misses: 0,
            keys: 0,
            ksize: 0,
            vsize: 0
        };

        // reset check period
        this.#_killCheckPeriod();
        this.#_checkData( _startPeriod );

        this.emit( "flush" );

    }


    /**
     * flush the stats and reset all counters to 0
     */
    flushStats(){

        // reset stats
        this.stats = {
            hits: 0,
            misses: 0,
            keys: 0,
            ksize: 0,
            vsize: 0
        };

        this.emit( "flush_stats" );

    }


    /**
     * This will clear the interval timeout which is set on checkperiod option.
     */
    close() {
        this.#_killCheckPeriod();
    }


    /**
     * Check all the cached data and delete the invalid values
     * @param {null|boolean} startPeriod 
     */
    #_checkData( startPeriod ){
        // run the housekeeping method
        if (startPeriod == null) { startPeriod = true; }
        for (let key in this.data) {
            const value = this.data[key];
            this.#_check( key, value );
        }

        if (startPeriod && (this.options.checkperiod > 0)) {
            this.checkTimeout = setTimeout( ()=>this.#_checkData(), ( this.options.checkperiod * 1000 ), startPeriod );
            if ((this.checkTimeout != null) && (this.checkTimeout.unref != null)) { this.checkTimeout.unref(); }
        }
    }

    /**
     * stop the checkdata period. Only needed to abort the script in testing mode.
     * @returns 
     */
    #_killCheckPeriod() {
        if (this.checkTimeout != null) { return clearTimeout( this.checkTimeout ); }
    }

    /**
     * check the value. If it's not valid any more delete it
     * @param {string|number} key 
     * @param {{t: number, v: any}} data 
     * @returns 
     */
    #_check( key, data ){
        let _retval = true;
        // data is invalid if the ttl is too old and is not 0
        // console.log data.t < Date.now(), data.t, Date.now()
        if ((data.t !== 0) && (data.t < Date.now())) {
            if (this.options.deleteOnExpire) {
                _retval = false;
                this.del( key );
            }
            this.emit( "expired", key, this.#_unwrap(data) );
        }

        return _retval;
    }

    /**
     * check if the type of a key is either `number` or `string`
     * @param {string|number} key 
     * @returns 
     */
    #_isInvalidKey( key ){
        if (!Array.from(this.validKeyTypes).includes(typeof key)) {
            return this.#_error( "EKEYTYPE", { type: typeof key });
        }
    }


    /**
     * internal method to wrap a value in an object with some metadata
     * @param {*} value 
     * @param {*} ttl 
     * @param {*} asClone 
     * @returns { {t:number, v: any} }
     */
    _wrap( value, ttl, asClone ){
        let oReturn;
        if (asClone == null) { asClone = true; }
        if (!this.options.useClones) {
            asClone = false;
        }
        // define the time to live
        const now = Date.now();
        let livetime = 0;

        // use given ttl
        if (ttl === 0) {
            livetime = 0;
        } else if (ttl) {
            livetime = now + ( ttl * 1000 );
        } else {
            // use standard ttl
            if (this.options.stdTTL === 0) {
                livetime = this.options.stdTTL;
            } else {
                livetime = now + ( this.options.stdTTL * 1000 );
            }
        }

        // return the wrapped value
        return oReturn = {
            t: livetime,
            v: asClone ? clone( value ) : value
        };
    }

    /**
     * internal method to extract get the value out of the wrapped value
     * @param {*} value 
     * @param {*} asClone 
     * @returns 
     */
    #_unwrap( value, asClone ){
        if (asClone == null) { asClone = true; }
        if (!this.options.useClones) {
            asClone = false;
        }
        if (value.v != null) {
            if (asClone) {
                return clone( value.v );
            } else {
                return value.v;
            }
        }
        return null;
    }


    /**
     * calculate the key length
     * @param {*} key 
     * @returns 
     */
    #_getKeyLength( key ){
        return key.toString().length;
    }


    /**
     * calculate the value length
     * @param {*} value 
     * @returns 
     */
    #_getValLength( value ){
        if (typeof value === "string") {
            // if the value is a String get the real length
            return value.length;
        } else if (this.options.forceString) {
            // force string if it's defined and not passed
            return JSON.stringify( value ).length;
        } else if (Array.isArray( value )) {
            // if the data is an Array multiply each element with a defined default length
            return this.options.arrayValueSize * value.length;
        } else if (typeof value === "number") {
            return 8;
        } else if (typeof (value != null ? value.then : undefined) === "function") {
            // if the data is a Promise, use defined default
            // (can't calculate actual/resolved value size synchronously)
            return this.options.promiseValueSize;
        } else if ((typeof Buffer !== 'undefined' && Buffer !== null ? Buffer.isBuffer(value) : undefined)) {
            return value.length;
        } else if ((value != null) && (typeof value === "object")) {
            // if the data is an Object multiply each element with a defined default length
            return this.options.objectValueSize * Object.keys( value ).length;
        } else if (typeof value === "boolean") {
            return 8;
        } else {
            // default fallback
            return 0;
        }
    }

    /**
     * handle an error message
     * @param {*} type 
     * @param {*} data 
     * @returns 
     */
    #_error( type, data ){
        // generate the error object
        if (data == null) { data = {}; }
        const error = new Error();
        error.name = type;
        error.errorcode = type;
        error.message = (this.ERRORS[ type ] != null) ? this.ERRORS[ type ]( data ) : "-";
        error.data = data;

        // return the error object
        return error;
    }

    /**
     * generate error message templates
     */
    #_initErrors() {
        this.ERRORS = {};
        for (let _errT in this._ERRORS) {
            const _errMsg = this._ERRORS[_errT];
            this.ERRORS[ _errT ] = this.createErrorMessage( _errMsg );
        }

    }

    #_generateSortedValueString(data) {
        // 获取对象的所有键并按字母升序排序
        const sortedKeys = Object.keys(data).sort();
        // 遍历排序后的键数组，获取对应的值，并将其转换为字符串（如果需要）
        const values = sortedKeys.map(key => {
            const value = data[key];
            // 如果值是对象，则递归调用此函数
            if (typeof value === 'object' && value !== null) {
                return this.#_generateSortedValueString(value);
            }
            // 如果值是布尔值，则转换为字符串
            return typeof value === 'boolean' ? String(value) : value;
        });
    
        
        // 将所有值拼接成一个字符串并返回
        return values.join('');
    }

    /**
     * 
     * @param {object} key 
     * @returns { {sta: boolean,key?: string, err?: Error} }
     */
    genKey( key, prefix ) {
        if (key === null) {
            throw this.#_error( "EKEYTYPE", { type: 'null' });
        }

        if( typeof prefix !== 'string' || prefix.length === 0 ) {
            throw this.#_error( "EGENKEYERR", { type: typeof prefix });
        }

        return `${prefix}_${this.#_generateSortedValueString(key)}`;
    }


    createErrorMessage(errMsg) { return args => errMsg.replace("__key", args.type); }
};

module.exports = YWCache;
