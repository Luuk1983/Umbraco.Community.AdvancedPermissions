using NSubstitute;
using Umbraco.Cms.Core.Models.Entities;
using Umbraco.Community.AdvancedPermissions.Abstractions.Constants;
using Umbraco.Community.AdvancedPermissions.Services;

namespace Umbraco.Community.AdvancedPermissions.Tests;

/// <summary>
/// Tests <see cref="RuleTree"/>: which nodes a tree narrowed down to the nodes with rules contains, and in
/// which order.
/// </summary>
public sealed class RuleTreeTests
{
    private readonly List<IEntitySlim> _entities = [];
    private readonly List<Guid[]> _keyCalls = [];
    private readonly List<int[]> _idCalls = [];
    private readonly HashSet<string> _hiddenPaths = [];

    /// <summary>A node comes back with every node above it, top first, each naming its parent.</summary>
    [Fact]
    public void Build_ReturnsNodeWithItsAncestors_DepthFirst()
    {
        var home = Add(1, "-1,1");
        var products = Add(2, "-1,1,2");
        var shirts = Add(3, "-1,1,2,3");

        var result = Build(shirts.Key);

        Assert.Equal([home.Key, products.Key, shirts.Key], result.Select(n => n.Entity.Key));
        Assert.Equal([null, home.Key, products.Key], result.Select(n => n.ParentKey));
    }

    /// <summary>Two nodes below the same node do not list that node twice.</summary>
    [Fact]
    public void Build_SharedAncestor_IsReturnedOnce()
    {
        var home = Add(1, "-1,1");
        var a = Add(2, "-1,1,2", sortOrder: 0);
        var b = Add(3, "-1,1,3", sortOrder: 1);

        var result = Build(b.Key, a.Key);

        Assert.Equal([home.Key, a.Key, b.Key], result.Select(n => n.Entity.Key));
    }

    /// <summary>A node that has a rule and also lies above another one appears once, as itself.</summary>
    [Fact]
    public void Build_NodeThatIsAlsoAnAncestor_IsReturnedOnce()
    {
        var home = Add(1, "-1,1");
        var child = Add(2, "-1,1,2");

        var result = Build(home.Key, child.Key);

        Assert.Equal([home.Key, child.Key], result.Select(n => n.Entity.Key));
    }

    /// <summary>Siblings follow the caller's order, and a branch is finished before the next one starts.</summary>
    [Fact]
    public void Build_OrdersSiblings_WithTheGivenOrder_AndKeepsEachBranchTogether()
    {
        var b = Add(1, "-1,1", sortOrder: 1);
        var a = Add(2, "-1,2", sortOrder: 0);
        var a1 = Add(3, "-1,2,3");

        var result = Build(b.Key, a1.Key, a.Key);

        Assert.Equal([a.Key, a1.Key, b.Key], result.Select(n => n.Entity.Key));
    }

    /// <summary>
    /// A node the user may not see is left out, and the nodes above it do not give away that it exists.
    /// </summary>
    [Fact]
    public void Build_NodeThatMayNotBeSeen_IsLeftOut_AndSoAreItsAncestors()
    {
        Add(1, "-1,1");
        var hidden = Add(2, "-1,1,2");
        _hiddenPaths.Add("-1,1,2");

        Assert.Empty(Build(hidden.Key));
    }

    /// <summary>A node above that may not be seen is skipped; the node below it then has no parent.</summary>
    [Fact]
    public void Build_AncestorThatMayNotBeSeen_IsLeftOut_AndTheChildBecomesARoot()
    {
        Add(1, "-1,1");
        var child = Add(2, "-1,1,2");
        _hiddenPaths.Add("-1,1");

        var node = Assert.Single(Build(child.Key));

        Assert.Equal(child.Key, node.Entity.Key);
        Assert.Null(node.ParentKey);
    }

    /// <summary>Rules can outlive the node they are on: in the recycle bin, or gone altogether.</summary>
    [Fact]
    public void Build_TrashedOrUnknownNode_IsLeftOut()
    {
        var trashed = Add(1, "-1,-20,1", trashed: true);

        Assert.Empty(Build(trashed.Key, Guid.NewGuid()));
    }

    /// <summary>The virtual root holds the defaults and is not a node.</summary>
    [Fact]
    public void Build_VirtualRootKey_IsIgnored()
    {
        var home = Add(1, "-1,1");

        Build(AdvancedPermissionsConstants.VirtualRootNodeKey, home.Key);

        Assert.DoesNotContain(AdvancedPermissionsConstants.VirtualRootNodeKey, _keyCalls.SelectMany(k => k));
    }

    /// <summary>
    /// Umbraco's entity service answers an empty list of keys or ids with every node there is, so it must
    /// not be asked at all.
    /// </summary>
    [Fact]
    public void Build_NothingToLoad_NeverCallsTheLoaders()
    {
        Build();
        Build(AdvancedPermissionsConstants.VirtualRootNodeKey);
        Assert.Empty(_keyCalls);
        Assert.Empty(_idCalls);

        // A node at the top has nothing above it to load.
        Build(Add(1, "-1,1").Key);
        Assert.Empty(_idCalls);
    }

    /// <summary>A database accepts a limited number of parameters per query.</summary>
    [Fact]
    public void Build_ManyKeys_LoadsInBatches()
    {
        Build(Enumerable.Range(0, 2500).Select(_ => Guid.NewGuid()).ToArray());

        Assert.Equal(3, _keyCalls.Count);
        Assert.All(_keyCalls, call => Assert.InRange(call.Length, 1, RuleTree.BatchSize));
    }

    /// <summary>The nodes above are loaded in batches as well: a flat site can have one parent per rule.</summary>
    [Fact]
    public void Build_ManyAncestors_LoadsInBatches()
    {
        var keys = Enumerable.Range(1, 1500).Select(i => Add(i, $"-1,{i + 10000},{i}").Key).ToArray();

        Build(keys);

        Assert.Equal(2, _idCalls.Count);
        Assert.All(_idCalls, call => Assert.InRange(call.Length, 1, RuleTree.BatchSize));
    }

    /// <summary>An abandoned request does not go on loading.</summary>
    [Fact]
    public void Build_Cancelled_StopsBeforeLoading()
    {
        using var source = new CancellationTokenSource();
        source.Cancel();

        Assert.Throws<OperationCanceledException>(() => RuleTree.Build(
            [Guid.NewGuid()],
            _ => throw new InvalidOperationException("Nothing should be loaded."),
            _ => throw new InvalidOperationException("Nothing should be loaded."),
            _ => true,
            siblings => siblings,
            source.Token));
    }

    /// <summary>Builds the tree for the given keys from the added entities, ordering siblings by sort order.</summary>
    /// <param name="keys">The keys of the nodes with rules.</param>
    /// <returns>The nodes.</returns>
    private IReadOnlyList<RuleTreeEntity> Build(params Guid[] keys) =>
        RuleTree.Build(
            keys,
            wanted =>
            {
                _keyCalls.Add(wanted);
                return _entities.Where(e => wanted.Contains(e.Key));
            },
            wanted =>
            {
                _idCalls.Add(wanted);
                return _entities.Where(e => wanted.Contains(e.Id));
            },
            path => !_hiddenPaths.Contains(path),
            siblings => siblings.OrderBy(e => e.SortOrder));

    /// <summary>Adds an entity the loaders can find.</summary>
    /// <param name="id">The id.</param>
    /// <param name="path">The materialised path.</param>
    /// <param name="sortOrder">The sort order among its siblings.</param>
    /// <param name="trashed">Whether it is in the recycle bin.</param>
    /// <returns>The entity.</returns>
    private IEntitySlim Add(int id, string path, int sortOrder = 0, bool trashed = false)
    {
        var entity = Substitute.For<IEntitySlim>();
        entity.Id.Returns(id);
        entity.Key.Returns(Guid.NewGuid());
        entity.Path.Returns(path);
        entity.SortOrder.Returns(sortOrder);
        entity.Trashed.Returns(trashed);
        _entities.Add(entity);
        return entity;
    }
}
