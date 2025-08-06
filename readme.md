
# 说明
基于内存的缓存类


# 例子
```js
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
cache.set( keyT, {v:11222}, 20)


```

## 配置（ options）
```js
options = {
    // 把所有元素转换为字符串
    forceString: false,
    //
    objectValueSize: 80,
    promiseValueSize: 80,
    arrayValueSize: 40,
    // 缺省超期时间. 0 = infinity;
    stdTTL: 0,

    // 检测超期时间间隔秒
    checkperiod: 600,

    // 是否开启 clone, true, get 将返回一份副本，false将返回引用    
    useClones: true,

    // 是否在超期时自动删除
    deleteOnExpire: true,

    // 最大键数量
    maxKeys: -1
}
```

