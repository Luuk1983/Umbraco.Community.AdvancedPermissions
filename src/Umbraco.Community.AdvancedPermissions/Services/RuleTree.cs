using Umbraco.Cms.Core.Models.Entities;
using Umbraco.Community.AdvancedPermissions.Abstractions.Constants;

namespace Umbraco.Community.AdvancedPermissions.Services;

/// <summary>
/// A node in a tree narrowed down to the nodes with rules.
/// </summary>
/// <param name="Entity">The node.</param>
/// <param name="ParentKey">The nearest node above it in the same result, or <see langword="null"/> at the top.</param>
internal sealed record RuleTreeEntity(IEntitySlim Entity, Guid? ParentKey);

/// <summary>
/// Works out which nodes a tree contains when it is narrowed down to the nodes with rules: those nodes, and
/// every node above them so that the way there can be shown.
/// </summary>
/// <remarks>
/// Knows nothing about content or the Library. The caller supplies how nodes are loaded, which ones may be
/// seen and how siblings are ordered.
/// </remarks>
internal static class RuleTree
{
    /// <summary>
    /// How many nodes are asked for at once. A database accepts a limited number of parameters per query
    /// (about 2100 on SQL Server), and Umbraco's entity service does not split a long list itself.
    /// </summary>
    internal const int BatchSize = 1000;

    /// <summary>
    /// Builds the tree.
    /// </summary>
    /// <param name="nodeKeys">
    /// The keys of the nodes to show. The virtual root, nodes that no longer exist and nodes in the recycle
    /// bin are ignored.
    /// </param>
    /// <param name="loadByKeys">Loads nodes by key. Never called with an empty list.</param>
    /// <param name="loadByIds">Loads nodes by id. Never called with an empty list.</param>
    /// <param name="canSee">Whether the current user may see the node with the given materialised path.</param>
    /// <param name="orderSiblings">Puts the children of one node in display order.</param>
    /// <param name="cancellationToken">Checked before every batch, so an abandoned request stops loading.</param>
    /// <returns>The nodes depth-first: a node comes before the nodes below it, and those before its next sibling.</returns>
    public static IReadOnlyList<RuleTreeEntity> Build(
        IEnumerable<Guid> nodeKeys,
        Func<Guid[], IEnumerable<IEntitySlim>> loadByKeys,
        Func<int[], IEnumerable<IEntitySlim>> loadByIds,
        Func<string, bool> canSee,
        Func<IEnumerable<IEntitySlim>, IEnumerable<IEntitySlim>> orderSiblings,
        CancellationToken cancellationToken = default)
    {
        // Chunk yields nothing for an empty list, which matters: the entity service reads "no keys" as
        // "every node there is".
        var byId = nodeKeys
            .Where(key => key != AdvancedPermissionsConstants.VirtualRootNodeKey)
            .Distinct()
            .Chunk(BatchSize)
            .SelectMany(keys => Load(loadByKeys, keys))
            .Where(node => !node.Trashed && canSee(node.Path))
            .DistinctBy(node => node.Id)
            .ToDictionary(node => node.Id);

        // Only the nodes above a visible one are looked up, so a hidden node does not give itself away
        // through a path that leads nowhere.
        var ancestors = byId.Values
            .SelectMany(AncestorIds)
            .Distinct()
            .Where(id => !byId.ContainsKey(id))
            .Chunk(BatchSize)
            .SelectMany(ids => Load(loadByIds, ids))
            .Where(node => canSee(node.Path))
            .ToList();
        foreach (var ancestor in ancestors)
        {
            byId.TryAdd(ancestor.Id, ancestor);
        }

        // 0 stands for the top; it is never the id of a node.
        var childrenByParent = byId.Values.ToLookup(node => AncestorIds(node).LastOrDefault(byId.ContainsKey));

        var result = new List<RuleTreeEntity>(byId.Count);
        AddLevel(0, null);
        return result;

        IEnumerable<IEntitySlim> Load<TKey>(Func<TKey[], IEnumerable<IEntitySlim>> load, TKey[] batch)
        {
            cancellationToken.ThrowIfCancellationRequested();
            return load(batch);
        }

        void AddLevel(int parentId, Guid? parentKey)
        {
            foreach (var node in orderSiblings(childrenByParent[parentId]))
            {
                result.Add(new RuleTreeEntity(node, parentKey));
                AddLevel(node.Id, node.Key);
            }
        }
    }

    /// <summary>
    /// Reads the ids of the nodes above a node from its materialised path, e.g. <c>-1,1050,1063</c>.
    /// </summary>
    /// <param name="node">The node.</param>
    /// <returns>The ids from the top down, without the system root and the node itself.</returns>
    private static IEnumerable<int> AncestorIds(IEntitySlim node) =>
        node.Path
            .Split(',')
            .Select(part => int.TryParse(part, out var id) ? id : 0)
            .Where(id => id > 0 && id != node.Id);
}
