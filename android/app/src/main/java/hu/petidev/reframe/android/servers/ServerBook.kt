package hu.petidev.reframe.android.servers

/** What the phone holds about servers outside the list. */
interface Phone {
    /** Ends what the phone holds for this server's address: the login and the push registration. */
    fun forget(server: Server)

    fun listChanged(servers: List<Server>)
}

/** Every change of the list goes through here, so that the phone follows it. */
class ServerBook(val store: ServerStore, private val phone: Phone) {
    fun add(name: String, origin: Origin): Server =
        store.add(name, origin).also { phone.listChanged(store.servers()) }

    fun edit(id: String, name: String, origin: Origin) {
        val old = store.find(id) ?: return
        if (old.origin != origin) phone.forget(old)
        store.update(id, name, origin)
        phone.listChanged(store.servers())
    }

    fun remove(id: String) {
        val old = store.find(id) ?: return
        phone.forget(old)
        store.remove(id)
        phone.listChanged(store.servers())
    }
}
