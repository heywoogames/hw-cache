const  Cache = require('./main.js');





(async () => {
    const cache = new Cache({
        checkperiod: 10
    })

    cache.on('expired', (key) => {
        console.log('expired', key);
    });

    cache.on('set', (key,v) => {
        console.log('set', key,v);
    });

    cache.on('del', (key,v) => {
        console.log('del', key,v);
    });



    cache.set('key1', 'value1', 5);
    console.log(cache.get('key1')) // value1)
    console.log( cache.getTtl('key1') )
    cache.set('key2', new Date(), 15);
    cache.mset([{key:'key_1', val:12, ttl:10 }])
    cache.ttl('key1', 20)

    const key = {kk:1,vv:2};
    let keyT = cache.genKey(key,'pp');
    cache.set( keyT, {v:11222}, 10)

    console.log( cache.getByPrefix('key') )
    console.log( cache.getBySuffix('_1') )

    console.log(cache.stats )
    let timer =setInterval(() => {
        try{
            if(cache.has('key2')) {
                console.log(cache.get('key2'))
                cache.del('key2')
            }

            if( cache.has('key_1') ) {
                cache.delBySuffix('_1');
            }

            if( cache.has('key1') ) {
                cache.delByPrefix('key');
            }

            if( cache.stats.keys === 0 ) {
                clearInterval(timer);
                console.log('done')
            }

        } catch(err) {
            console.log(err)
        }

    }, 2000)


})()


