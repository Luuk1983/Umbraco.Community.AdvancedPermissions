using System.Runtime.CompilerServices;
using Umbraco.Cms.Core.Cache;
using Umbraco.Cms.Core.Models;
using Umbraco.Cms.Core.Models.Membership;
using Umbraco.Cms.Core.Models.ServerEvents;
using Umbraco.Cms.Core.ServerEvents;
using Umbraco.Cms.Core.Services;
using Umbraco.Community.AdvancedPermissions.Abstractions.Constants;
using Umbraco.Community.AdvancedPermissions.Abstractions.Interfaces;
using Umbraco.Community.AdvancedPermissions.Caching;

namespace Umbraco.Community.AdvancedPermissions.ServerEvents;

/// <summary>
/// Keeps Umbraco's own entity server events away from users whose effective Read is denied on the node
/// the event concerns (issue #70).
/// </summary>
/// <remarks>
/// <para>
/// Umbraco gates its document and Library events only by start nodes, so a user the package denies Read
/// on a node could still hear that it was created, updated, moved or trashed. The events carry only a key
/// and an event type, but that is still something the Read model says the user may not see.
/// </para>
/// <para>
/// <b>How Umbraco combines filters.</b> For a filtered source, Umbraco asks every filter registered for
/// that source once per connected user, and delivers the event only to users every filter lets through.
/// Umbraco's start-node filter therefore still runs; this one only adds the Read check on top. It never
/// widens what Umbraco decides.
/// </para>
/// <para>
/// <b>One subclass per tree.</b> The filter is told the user and a routing context carrying the entity's
/// tree path, but not which source the event came from. The path alone does not say whether its ids are
/// documents or Library nodes, so documents and the Library each get their own subclass, with their own
/// permission store and Read verb.
/// </para>
/// <para>
/// <b>Cost.</b> An event fans out to every connected user, so the work is split by what it depends on.
/// Turning the path's ids into node keys depends only on the event, so it is done once per event: the
/// result is attached to the routing context instance Umbraco passes for every user, and is dropped with
/// it. Resolving Read depends on the user, and goes through the node-permission service, whose per-user,
/// per-node cache and per-group entry cache make a repeat lookup a dictionary read.
/// </para>
/// <para>
/// <b>Paths that do not fully resolve.</b> A path is missing only when Umbraco could not find the entity;
/// Umbraco's own start-node filter already refuses such an event, so this filter lets it through rather
/// than decide it twice. A permanently deleted node no longer exists, so it is judged by its nearest
/// surviving ancestor: a Read deny that reaches down from there still hides the delete. When nothing on
/// the path survives (a node deleted from the recycle bin), the group defaults decide, as they do for the
/// package's other recycle bin checks.
/// </para>
/// </remarks>
/// <param name="permissionService">Resolves effective permissions in this filter's tree.</param>
/// <param name="entityService">Maps the path's node ids to node keys.</param>
/// <param name="contentTypes">
/// Where the document type of the node is left for the resolution, so it isn't read again. Only documents have
/// rules for one document type.
/// </param>
internal abstract class ReadPermissionServerEventAccessFilter(
    INodePermissionService permissionService,
    IEntityService entityService,
    ContentTypeOfNodeCache? contentTypes = null)
    : IServerEventAccessFilter
{
    /// <summary>
    /// The resolved path per event. Keyed on the routing context instance, which Umbraco creates per event
    /// and passes unchanged for every user, so the entry lives exactly as long as the event does.
    /// </summary>
    private readonly ConditionalWeakTable<ServerEventRoutingContext, ResolvedPath> _resolvedPaths = new();

    /// <inheritdoc />
    public abstract IEnumerable<string> FilteredEventSources { get; }

    /// <summary>
    /// Gets the object types the ids in this tree's paths belong to.
    /// </summary>
    protected abstract IReadOnlyList<UmbracoObjectTypes> TreeObjectTypes { get; }

    /// <summary>
    /// Gets the verb that decides whether a user may see a node in this tree.
    /// </summary>
    protected abstract string ReadVerb { get; }

    /// <inheritdoc />
    public async Task<bool> HasAccessAsync(IUser user, ServerEventRoutingContext context)
    {
        if (string.IsNullOrWhiteSpace(context.EntityPath))
        {
            return true;
        }

        var path = _resolvedPaths.GetValue(context, c => ResolvePath(c.EntityPath!));

        contentTypes?.Offer(user, path.NodeKey, path.ContentTypeKey);
        var resolved = await permissionService.ResolveAllAsync(user.Key, path.NodeKey, path.PathFromRoot, [ReadVerb]);
        return resolved.TryGetValue(ReadVerb, out var read) && read.IsAllowed;
    }

    /// <summary>
    /// Turns a tree path into the node to resolve Read on and its path from the root.
    /// </summary>
    /// <param name="entityPath">The entity's tree path, for example <c>-1,1001,1002</c>.</param>
    /// <returns>
    /// The entity itself when it exists; otherwise its nearest surviving ancestor; otherwise the package's
    /// virtual root, where the group defaults live.
    /// </returns>
    private ResolvedPath ResolvePath(string entityPath)
    {
        // Negative ids are the tree root and the recycle bin: not nodes, and never stored against.
        var ids = entityPath
            .Split(',')
            .Select(s => int.TryParse(s, out var id) ? id : 0)
            .Where(id => id > 0)
            .ToArray();

        // Never call GetAll with no ids: it then returns every entity of the type.
        var nodesById = ids.Length == 0
            ? []
            : entityService.GetAll(TreeObjectTypes, ids).ToDictionary(e => e.Id);

        var nodes = ids
            .Where(nodesById.ContainsKey)
            .Select(id => nodesById[id])
            .ToList();

        return nodes.Count == 0
            ? new ResolvedPath(AdvancedPermissionsConstants.VirtualRootNodeKey, [AdvancedPermissionsConstants.VirtualRootNodeKey], null)
            : new ResolvedPath(nodes[^1].Key, nodes.ConvertAll(node => node.Key), ContentTypeOfNodeCache.ContentTypeOf(nodes[^1]));
    }

    /// <summary>
    /// The node an event's Read is resolved on, and its path from the root.
    /// </summary>
    /// <param name="NodeKey">The node to resolve Read on.</param>
    /// <param name="PathFromRoot">The node keys from the root down to and including <paramref name="NodeKey"/>.</param>
    /// <param name="ContentTypeKey">The document type of <paramref name="NodeKey"/>, if it has one.</param>
    private sealed record ResolvedPath(Guid NodeKey, IReadOnlyList<Guid> PathFromRoot, Guid? ContentTypeKey);
}

/// <summary>
/// Keeps Umbraco's document events away from users denied Read (<c>Umb.Document.Read</c>) on the document.
/// </summary>
/// <param name="permissionService">Resolves effective content permissions.</param>
/// <param name="entityService">Maps document ids to keys.</param>
/// <param name="appCaches">Umbraco's application caches, which hold the document type of pages.</param>
internal sealed class DocumentReadServerEventAccessFilter(
    IAdvancedPermissionService permissionService,
    IEntityService entityService,
    AppCaches appCaches)
    : ReadPermissionServerEventAccessFilter(permissionService, entityService, new ContentTypeOfNodeCache(appCaches))
{
    /// <summary>Creates the filter without a cache for document types: a rule for one type then takes one more read per event.</summary>
    /// <param name="permissionService">Resolves effective content permissions.</param>
    /// <param name="entityService">Maps document ids to keys.</param>
    public DocumentReadServerEventAccessFilter(IAdvancedPermissionService permissionService, IEntityService entityService)
        : this(permissionService, entityService, AppCaches.NoCache)
    {
    }

    /// <inheritdoc />
    public override IEnumerable<string> FilteredEventSources => [global::Umbraco.Cms.Core.Constants.ServerEvents.EventSource.Document];

    /// <inheritdoc />
    protected override IReadOnlyList<UmbracoObjectTypes> TreeObjectTypes => [UmbracoObjectTypes.Document];

    /// <inheritdoc />
    protected override string ReadVerb => AdvancedPermissionsConstants.VerbRead;
}

/// <summary>
/// Keeps Umbraco's Library element and folder events away from users denied Read on the node.
/// </summary>
/// <remarks>
/// Elements and folders share one tree and one permission store, and folder permissions are stored
/// against the canonical element verbs, so one filter serves both sources with <c>Umb.Element.Read</c>.
/// </remarks>
/// <param name="permissionService">Resolves effective Library permissions.</param>
/// <param name="entityService">Maps element and folder ids to keys.</param>
internal sealed class ElementReadServerEventAccessFilter(
    IElementNodePermissionService permissionService,
    IEntityService entityService)
    : ReadPermissionServerEventAccessFilter(permissionService, entityService)
{
    /// <inheritdoc />
    public override IEnumerable<string> FilteredEventSources =>
    [
        global::Umbraco.Cms.Core.Constants.ServerEvents.EventSource.Element,
        global::Umbraco.Cms.Core.Constants.ServerEvents.EventSource.ElementContainer,
    ];

    /// <inheritdoc />
    protected override IReadOnlyList<UmbracoObjectTypes> TreeObjectTypes =>
        [UmbracoObjectTypes.Element, UmbracoObjectTypes.ElementContainer];

    /// <inheritdoc />
    protected override string ReadVerb => AdvancedPermissionsConstants.VerbElementRead;
}
